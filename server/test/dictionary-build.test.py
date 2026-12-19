"""Offline tiny-fixture tests; does not open real downloads or run the builder."""
import importlib.util, pathlib, unittest, tempfile, gzip, json, sys, sqlite3
from unittest.mock import patch
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('builder', pathlib.Path(__file__).resolve().parents[2]/'scripts/build-dictionaries.py')
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)

class BuildTests(unittest.TestCase):
    def test_topics_preserved_and_specialist_senses_do_not_consume_common_budget(self):
        with tempfile.TemporaryDirectory() as directory:
            path=pathlib.Path(directory)/'source.gz'
            specialized=[{'glosses':[topic],'topics':[topic]} for topic in ['mathematics','law','computing','medicine','biology','chemistry','physics','linguistics','grammar']]
            row={'word':'relationship','lang_code':'en','senses':specialized+[{'glosses':['common '+str(i)]} for i in range(4)]}
            with gzip.open(path,'wt',encoding='utf-8') as f:f.write(json.dumps(row)+'\n')
            result=json.loads(list(builder.records('kaikki-en',path))[0][2])
            self.assertEqual(result[0]['topics'],['mathematics'])
            self.assertEqual([s['glosses'][0] for s in result[-3:]],['common 0','common 1','common 2'])
    def test_translation_reverse_index(self):
        db=sqlite3.connect(':memory:')
        db.execute('CREATE TABLE entries(lang TEXT,translations TEXT)')
        db.execute('INSERT INTO entries VALUES (?,?)',('en',json.dumps([{'lang':'zh','word':'缘分','sense':'destiny'},{'lang':'ja','word':'運命'}])))
        builder.build_translation_index(db)
        self.assertEqual(db.execute('SELECT sense FROM reverse_translations WHERE lang=? AND word=?',('zh','缘分')).fetchone()[0],'destiny')
        self.assertIsNone(db.execute('SELECT sense FROM reverse_translations WHERE lang=? AND word=?',('it','缘分')).fetchone())
        db.close()
    def test_common_senses_not_lost_after_first_five(self):
        with tempfile.TemporaryDirectory() as directory:
            path=pathlib.Path(directory)/'source.gz'
            row={'word':'word','lang_code':'en','senses':[{'glosses':[tag],'tags':[tag]} for tag in ['archaic','obsolete','rare','dialectal','historical']]+[{'glosses':[str(i)]} for i in range(4)]}
            with gzip.open(path,'wt',encoding='utf-8') as f:f.write(json.dumps(row)+'\n')
            result=json.loads(list(builder.records('kaikki-en',path))[0][2])
            self.assertEqual(len(result),8)
            self.assertEqual(result[-1]['glosses'],['2'])
    def test_reverse_index_whole_words(self):
        db=sqlite3.connect(':memory:')
        db.execute('CREATE TABLE entries(senses TEXT)')
        db.execute('INSERT INTO entries VALUES (?)',(json.dumps([{'glosses':["Serendipity; serendipity-like; serendipity's effect"]}]),))
        builder.build_reverse_index(db)
        self.assertEqual(db.execute("SELECT count(*) FROM reverse_tokens WHERE token='serendipity'").fetchone()[0],1)
        db.close()
    def test_hash_mismatch_stops_before_output(self):
        with tempfile.TemporaryDirectory() as directory:
            root=pathlib.Path(directory)
            probe=root/'probe'; (probe/'downloads').mkdir(parents=True)
            (root/'data-dictionaries').mkdir()
            raw=probe/'downloads'/'source.gz'; raw.write_bytes(b'local fixture')
            manifest=[{'name':'kaikki-en','local':'source.gz','sha256':builder.digest(raw)}]
            (probe/'selected-downloads.json').write_text(json.dumps(manifest),'utf-8')
            (root/'data-dictionaries/sources.json').write_text(json.dumps({'sources':[{'name':'kaikki-en','sha256':'wrong'}]}),'utf-8')
            output=root/'output'
            with patch.object(builder,'ROOT',root), patch('sys.argv',['build','--probe',str(probe),'--output',str(output)]):
                with self.assertRaisesRegex(ValueError,'SHA-256 mismatch'):builder.main()
            self.assertFalse(output.exists())
    def test_translation_language_and_sense(self):
        row={'translations':[{'word':'松','code':'cmn','sense':'tree','tags':['literary']}, {'word':'松','lang_code':'zh','sense':'tree'}, {'word':'松','lang_code':'ja'}, {'word':'pino','code':'es'}]}
        result=builder.translations(row)
        self.assertEqual([r['lang'] for r in result],['zh','ja'])
        self.assertEqual(result[0]['sense'],'tree')
        self.assertEqual(result[0]['tags'],['literary'])
    def test_five_senses_and_redirects(self):
        with tempfile.TemporaryDirectory() as directory:
            path=pathlib.Path(directory)/'source.gz'
            row={'word':'pine','lang_code':'en','senses':[{'glosses':[str(i)]} for i in range(8)]+[{'form_of':[{'word':'root'}]}], 'etymology_text':'origin','translations':[{'word':'松','code':'zh'}]}
            with gzip.open(path,'wt',encoding='utf-8') as f:f.write(json.dumps(row)+'\n')
            result=list(builder.records('kaikki-en',path))[0]
            self.assertEqual(len(json.loads(result[2])),6)
            self.assertEqual(result[3],'origin')
            self.assertEqual(json.loads(result[4])[0]['word'],'松')
    def test_cedict_pair(self):
        with tempfile.TemporaryDirectory() as directory:
            path=pathlib.Path(directory)/'source.gz'
            with gzip.open(path,'wt',encoding='utf-8') as f:f.write('# fixture\n緣分 缘分 [yuan2 fen4] /fate; affinity/\n')
            rows=list(builder.records('cedict',path))
            self.assertEqual([r[0] for r in rows],['緣分','缘分'])
            self.assertEqual(json.loads(rows[1][2])[-1]['alt_of'][0]['word'],'緣分')
            self.assertEqual(rows[0][4],'[]')

if __name__=='__main__':unittest.main()
