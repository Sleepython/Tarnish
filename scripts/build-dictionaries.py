"""Build five dictionary-evidence databases from pinned local files; no network.

Adapted from the dictionary branch builder. Never overwrite an existing database.
"""
import argparse, gzip, hashlib, json, pathlib, re, sqlite3

ROOT = pathlib.Path(__file__).resolve().parents[1]
NAMES = ['kaikki-en', 'kaikki-zh', 'kaikki-ja', 'kaikki-it', 'cedict']
SPECIALIST = re.compile(r'\b(mathematics|mathematical|maths?|algebra|geometry|calculus|statistics|law|legal|computing|computer[ -]science|programming|informatics|medicine|medical|anatomy|pathology|biology|biological|botany|zoology|genetics|chemistry|chemical|physics|linguistics|grammar|phonology|phonetics|morphology|syntax|semantics|sciences?|engineering|technology|electronics|electricity|economics|finance|accounting|astronomy|geology|mineralogy|paleontology|music|heraldry|nautical|military|architecture)\b',re.I)
def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''): h.update(chunk)
    return h.hexdigest()
def packed(value): return json.dumps(value, ensure_ascii=False, separators=(',', ':'))

def build_translation_index(db):
    db.execute('CREATE TABLE reverse_translations(lang TEXT NOT NULL,word TEXT NOT NULL,entry_id INTEGER NOT NULL,sense TEXT NOT NULL)')
    batch=[]
    for entry_id, value in db.execute('SELECT rowid,translations FROM entries WHERE lang="en"'):
        for item in json.loads(value):
            batch.append((item['lang'],item['word'],entry_id,item.get('sense','')))
        if len(batch)>=5000:
            db.executemany('INSERT INTO reverse_translations VALUES (?,?,?,?)',batch);batch=[]
    if batch: db.executemany('INSERT INTO reverse_translations VALUES (?,?,?,?)',batch)
    db.execute('CREATE INDEX translation_lookup ON reverse_translations(lang,word,entry_id)');db.commit()
def build_reverse_index(db):
    db.execute('CREATE TABLE reverse_tokens(token TEXT NOT NULL,entry_id INTEGER NOT NULL)')
    batch=[]
    for entry_id, senses in db.execute('SELECT rowid,senses FROM entries'):
        tokens=set()
        for sense in json.loads(senses):
            for gloss in sense.get('glosses',[]): tokens.update(re.findall(r'[a-z]+',gloss.lower()))
        batch.extend((token,entry_id) for token in sorted(tokens))
        if len(batch)>=5000:
            db.executemany('INSERT INTO reverse_tokens VALUES (?,?)',batch);batch=[]
    if batch: db.executemany('INSERT INTO reverse_tokens VALUES (?,?)',batch)
    db.execute('CREATE INDEX reverse_lookup ON reverse_tokens(token,entry_id)');db.commit()
def translations(row):
    output = []
    seen = set()
    for item in row.get('translations', []):
        lang = item.get('lang_code') or item.get('code')
        if lang == 'cmn': lang = 'zh'
        word = item.get('word', '').strip()
        if lang not in ['en', 'zh', 'ja', 'it'] or not word: continue
        key = (lang, word, item.get('sense', ''))
        if key in seen: continue
        seen.add(key)
        output.append({'word':word, 'lang':lang, 'sense':item.get('sense', ''), 'tags':item.get('tags', [])})
    return output
def records(name, path):
    if name.startswith('kaikki-'):
        with gzip.open(path, 'rt', encoding='utf-8') as f:
            for line in f:
                row = json.loads(line)
                senses = [{k:s[k] for k in ['glosses','tags','raw_tags','topics','form_of','alt_of'] if s.get(k)} for s in row.get('senses',[])]
                etym = row.get('etymology_text') or ''
                if row.get('word'):
                    # Five lexical senses; retain explicit redirects separately for lookup.
                    all_lexical = [s for s in senses if not s.get('form_of') and not s.get('alt_of')]
                    lexical = all_lexical[:5]
                    common = [s for s in all_lexical if not any(re.search(r'\b(archaic|obsolete|rare|dialectal|historical)\b',t,re.I) for t in s.get('tags',[])+s.get('raw_tags',[]))
                        and not any(SPECIALIST.search(t) for t in s.get('tags',[])+s.get('raw_tags',[])+s.get('topics',[]))][:3]
                    lexical += [s for s in common if s not in lexical]
                    redirects = [s for s in senses if s.get('form_of') or s.get('alt_of')]
                    yield row['word'], row.get('lang_code',''), packed(lexical + redirects), etym if isinstance(etym,str) else packed(etym), packed(translations(row))
    else:
        if name != 'cedict': raise ValueError('Unsupported dictionary source: '+name)
        with gzip.open(path,'rt',encoding='utf-8-sig') as f:
            for line in f:
                if not line.strip() or line.startswith('#'): continue
                m = re.match(r'^(\S+)\s+(\S+)\s+\[.*?\].*?\s+/(.*)/\s*(?:#.*)?$',line)
                if not m: raise ValueError('Unrecognized dictionary row')
                trad,simp,gloss = m.groups()
                for word in dict.fromkeys([trad,simp]):
                    senses = [{'glosses':[s]} for s in gloss.split('/') if s][:5]
                    # Preserve official spelling pairs inside senses, without adding table columns.
                    other = simp if word == trad else trad
                    if word != other: senses.append({'alt_of':[{'word':other}], 'tags':['orthographic-pair']})
                    yield word, 'zh', packed(senses), '', '[]'

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--probe',type=pathlib.Path,default=ROOT.parent/'dict-probe')
    parser.add_argument('--output',type=pathlib.Path,default=ROOT/'data-dictionaries/evidence-sqlite-v22')
    args = parser.parse_args()
    manifest = json.loads((args.probe/'selected-downloads.json').read_text(encoding='utf-8'))
    pinned = json.loads((ROOT/'data-dictionaries/sources.json').read_text(encoding='utf-8'))
    # Verify every source before writing any database. Manifest edits cannot silently change pins.
    sources = []
    for name in NAMES:
        row = next(x for x in manifest if x['name']==name)
        pin = next(x for x in pinned['sources'] if x['name']==name)
        path = args.probe/'downloads'/row['local']
        if row['sha256'] != pin['sha256'] or digest(path) != pin['sha256']: raise ValueError('SHA-256 mismatch: '+name)
        print('SHA-256 verified: '+name, flush=True)
        sources.append((name,path))
    args.output.mkdir(parents=True,exist_ok=True)
    for name,path in sources:
        target = args.output/(name+'.sqlite')
        if target.exists(): raise FileExistsError('Choose a fresh output directory: '+str(target))
        temp = target.with_suffix('.sqlite.tmp')
        if temp.exists(): raise FileExistsError(str(temp))
        db = sqlite3.connect(temp)
        try:
            db.executescript('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-8192; PRAGMA temp_store=FILE; CREATE TABLE entries(word TEXT NOT NULL,lang TEXT NOT NULL,senses TEXT NOT NULL,etymology TEXT NOT NULL,translations TEXT NOT NULL);')
            batch=[]; count=0
            for row in records(name,path):
                batch.append(row)
                if len(batch)>=2000:
                    db.executemany('INSERT INTO entries VALUES (?,?,?,?,?)',batch);count+=len(batch);batch=[]
            if batch: db.executemany('INSERT INTO entries VALUES (?,?,?,?,?)',batch);count+=len(batch)
            db.execute('CREATE INDEX lookup ON entries(lang,word)');db.commit()
            if name == 'cedict':
                # Indexed candidate shortlist; the query still verifies whole-word matches
                # against the original gloss and ranks gloss-initial matches first.
                build_reverse_index(db)
            if name == 'kaikki-en': build_translation_index(db)
            assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
        finally: db.close()
        temp.rename(target)
        print(name, count, target.stat().st_size, flush=True)
    (args.output/'version.json').write_text(packed({'version':pinned['version']}),encoding='utf-8')
if __name__=='__main__': main()
