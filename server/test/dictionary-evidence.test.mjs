import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import SQLite from 'better-sqlite3'
import { Dictionary, glossCandidates } from '../src/retrievers/dictionary.ts'

function fixture(t, files) {
  const directory = mkdtempSync(join(tmpdir(), 'silver-dict-evidence-'))
  for (const [name, rows] of Object.entries(files)) {
    const db = new SQLite(join(directory, name + '.sqlite'))
    db.exec('CREATE TABLE entries(word TEXT,lang TEXT,senses TEXT,etymology TEXT,translations TEXT); CREATE INDEX lookup ON entries(lang,word)')
    for (const row of rows) db.prepare('INSERT INTO entries VALUES (?,?,?,?,?)').run(row.word, row.lang, JSON.stringify(row.senses || []), row.etymology || '', JSON.stringify(row.translations || []))
    if (name === 'cedict') {
      db.exec('CREATE TABLE reverse_tokens(token TEXT,entry_id INTEGER); CREATE INDEX reverse_lookup ON reverse_tokens(token,entry_id)')
      for (const row of db.prepare('SELECT rowid,senses FROM entries').all()) {
        const tokens = new Set(JSON.parse(row.senses).flatMap(s => s.glosses || []).flatMap(s => s.toLowerCase().match(/[a-z]+/g) || []))
        for (const token of tokens) db.prepare('INSERT INTO reverse_tokens VALUES (?,?)').run(token, row.rowid)
      }
    }
    if (name === 'kaikki-en') {
      db.exec('CREATE TABLE reverse_translations(lang TEXT,word TEXT,entry_id INTEGER,sense TEXT); CREATE INDEX translation_lookup ON reverse_translations(lang,word,entry_id)')
      for (const row of db.prepare('SELECT rowid,translations FROM entries').all()) for (const item of JSON.parse(row.translations))
        db.prepare('INSERT INTO reverse_translations VALUES (?,?,?,?)').run(item.lang, item.word, row.rowid, item.sense || '')
    }
    db.close()
  }
  const dict = new Dictionary(directory)
  t.after(() => { dict.close(); rmSync(directory, { recursive: true, force: true }) })
  return { dict, directory }
}
const entry = (word, lang, gloss, extra = {}) => ({ word, lang, senses: [{ glosses: [gloss] }], ...extra })

test('CEDICT reverse: whole word, case-insensitive, gloss-initial priority, three candidates, no traditional duplicate', async t => {
  const { dict } = fixture(t, { cedict: [entry('中间', 'zh', 'a case of serendipity'), entry('错误', 'zh', 'serendipities'),
    entry('前缀', 'zh', 'xserendipity'), entry('偶然性', 'zh', 'Serendipity'),
    { word: '緣', lang: 'zh', senses: [{ glosses: ['serendipity-like effect'] }, { tags: ['orthographic-pair'], alt_of: [{ word: '缘' }] }] },
    { word: '缘', lang: 'zh', senses: [{ glosses: ['serendipity-like effect'] }, { tags: ['orthographic-pair'], alt_of: [{ word: '緣' }] }] },
    entry('巧合', 'zh', "serendipity's effect"), entry('第四', 'zh', 'serendipity')
  ], 'kaikki-en': [entry('serendipity', 'en', 'fortunate discoveries')] })
  const result = await dict.lookupForForge('SERENDIPITY', 'en', 'zh')
  assert.deepEqual(result.candidates.map(c => c.word), ['偶然性', '緣', '巧合'])
  assert.ok(result.candidates.every(c => c.candidateSource === 'cedict-reverse'))
  assert.ok(result.targets.length)
})
test('CEDICT reverse runs only without Chinese translations, never for en→ja or it→zh', async t => {
  const { dict } = fixture(t, { cedict: [entry('反查', 'zh', 'pine')], 'kaikki-en': [entry('pine', 'en', 'a tree', { translations: [{ word: '松', lang: 'zh' }] })] })
  const direct = await dict.lookupForForge('pine', 'en', 'zh')
  assert.equal(direct.candidates[0].candidateSource, 'wiktionary-translations')
  assert.deepEqual((await dict.lookupForForge('pine', 'en', 'ja')).candidates, [])
  assert.deepEqual((await dict.lookupForForge('pine', 'it', 'zh')).candidates, [])
})

test('dictionary evidence: gloss candidates exclude classifiers and strip notation, never invent synonyms', () => {
  assert.deepEqual(glossCandidates('CL:本[ben3],首[shou3]'), [])
  assert.deepEqual(glossCandidates('(concept of) time'), ['time'])
  assert.deepEqual(glossCandidates('to wed (generally speaking, whether to husband or wife)'), ['wed'])
  assert.deepEqual(glossCandidates('(Budd.) destiny'), ['destiny'])
  assert.deepEqual(glossCandidates('to admit; to concede'), ['admit', 'concede'])
  assert.deepEqual(glossCandidates('time (a measurement of time; a numerical indication)'), ['time'])
  assert.deepEqual(glossCandidates('time (unfinished'), [])
  assert.deepEqual(glossCandidates('fate or chance that brings people together'), ['fate', 'chance'])
  assert.deepEqual(glossCandidates('good luck, affinity with a person'), ['good luck', 'affinity'])
  assert.deepEqual(glossCandidates('a feeling that brings hope or fear'), ['feeling'])
})

test('dictionary evidence: missing databases, corrupt files and unknown languages return empty without requests', async t => {
  const { dict, directory } = fixture(t, {})
  writeFileSync(join(directory, 'kaikki-en.sqlite'), 'invalid SQLite')
  assert.equal(await dict.lookup('pine', 'en'), null)
  for (const lang of ['en', 'yue', 'other']) {
    const result = await dict.lookupForForge('missing', lang, 'zh')
    assert.equal(result.citations.length, 0)
    assert.equal(result.candidates.length, 0)
  }
})
test('dictionary evidence: source failure does not discard another source; databases remain byte-identical', async t => {
  const { dict, directory } = fixture(t, { cedict: [entry('缘分', 'zh', 'fate; affinity')], 'kaikki-en': [entry('fate', 'en', 'destiny'), entry('affinity', 'en', 'connection')] })
  writeFileSync(join(directory, 'kaikki-zh.sqlite'), 'broken')
  const { readFileSync } = await import('node:fs')
  const before = readFileSync(join(directory, 'cedict.sqlite'))
  const result = await dict.lookupForForge('缘分', 'zh', 'en')
  assert.deepEqual(result.candidates.map(c => c.word), ['fate', 'affinity'])
  assert.equal(result.targets[0].word, 'fate')
  assert.deepEqual(readFileSync(join(directory, 'cedict.sqlite')), before)
})

test('candidate priority: direct > Wiktionary reverse > attested gloss heads; exact language/word matching', async t => {
  const { dict } = fixture(t, {
    cedict: [entry('缘分', 'zh', 'fate or chance that brings people together; invented head')],
    'kaikki-zh': [entry('缘分', 'zh', 'connection', { translations: [{ word: 'affinity', lang: 'en' }] })],
    'kaikki-en': [entry('affinity', 'en', 'connection'), entry('fate', 'en', 'destiny', { translations: [{ word: '缘分', lang: 'zh', sense: 'destiny' }] }),
      entry('wrong', 'en', 'wrong', { translations: [{ word: '缘分', lang: 'ja' }] }), entry('substring', 'en', 'wrong', { translations: [{ word: '有缘分', lang: 'zh' }] }), entry('chance', 'en', 'luck')]
  })
  const result = await dict.lookupForForge('缘分', 'zh', 'en')
  assert.deepEqual(result.candidates.map(c => [c.word, c.candidateSource]), [['affinity', 'wiktionary-translations'], ['fate', 'wiktionary-reverse'], ['chance', 'gloss']])
  assert.deepEqual((await dict.reverseWiktionary('缘分', 'it')), [])
})

test('simplified etymology redirects to traditional; common senses filter tags before selecting three', async t => {
  const { dict } = fixture(t, { 'kaikki-zh': [entry('缘分', 'zh', 'fate'),
    { word: '缘', lang: 'zh', etymology: 'Simplified from 緣 (糹 → 纟).' }, entry('緣', 'zh', 'hem; edge', { etymology: 'Phono-semantic compound: silk and sound.' })],
    'kaikki-en': [{ word: 'fate', lang: 'en', senses: [
      ...['archaic', 'obsolete', 'rare', 'dialectal', 'historical'].map(tag => ({ glosses: ['Excluded ' + tag], tags: [tag] })),
      { glosses: ['Uncommon too'], raw_tags: ['Rare'] }, ...['Common one.', 'Common two.', 'Common three.', 'Common four.'].map(gloss => ({ glosses: [gloss] }))] }]
  })
  const result = await dict.lookupForForge('缘分', 'zh', 'en')
  assert.deepEqual(result.characters.map(e => e.word), ['緣'])
  assert.equal(result.characters[0].senses[0], 'hem; edge')
  assert.ok(!JSON.stringify(result.characters).includes('Simplified from'))
  assert.deepEqual(result.targets[0].commonSenses, ['Common one.', 'Common two.', 'Common three.'])
})

test('target senses exclude topics and discipline tags while source senses remain available', async t => {
  const { dict } = fixture(t, { cedict: [entry('关系', 'zh', 'relationship')], 'kaikki-en': [{ word: 'relationship', lang: 'en', senses: [
    { glosses: ['A connection.'] }, { glosses: ['The x-values and y-values.'], topics: ['mathematics', 'sciences'] },
    { glosses: ['A legal relation.'], raw_tags: ['law'] }, { glosses: ['Data links.'], tags: ['computing'] },
    { glosses: ['Kinship; being related by blood or marriage.'] }, { glosses: ['Romantic involvement.'] }
  ] }] })
  const result = await dict.lookupForForge('关系', 'zh', 'en')
  assert.deepEqual(result.targets[0].commonSenses, ['A connection.', 'Kinship; being related by blood or marriage.', 'Romantic involvement.'])
  assert.ok((await dict.lookup('relationship', 'en')).senses.some(s => s.includes('x-values')))
})
test('dictionary evidence: English translations filter by target, deduplicate and keep corresponding sense', async t => {
  const { dict } = fixture(t, {
    'kaikki-en': [entry('pine', 'en', 'an evergreen tree', { translations: [
      { word: '松', lang: 'zh', sense: 'tree' }, { word: '松', lang: 'zh', sense: 'tree' },
      { word: '松树', lang: 'zh', sense: 'tree' }, { word: '渴望', lang: 'zh', sense: 'long for' },
      { word: '想念', lang: 'zh' }, { word: '松', lang: 'ja' }
    ] })], 'kaikki-zh': [entry('松', 'zh', 'pine tree')]
  })
  const result = await dict.lookupForForge('pine', 'en', 'zh')
  assert.deepEqual(result.candidates.map(c => c.word), ['松', '松树', '渴望'])
  assert.equal(result.candidates[0].sense, 'tree')
  assert.equal(result.targets[0].word, '松')
  assert.ok(result.citations.some(c => c.role === 'target'))
})
test('dictionary evidence: Italian/Japanese to Chinese have source evidence only, no pivot', async t => {
  const { dict } = fixture(t, {
    'kaikki-it': [entry('traduttore', 'it', 'translator')],
    'kaikki-ja': [entry('居場所', 'ja', 'whereabouts')],
    'kaikki-en': [entry('translator', 'en', 'a translator', { translations: [{ word: '译者', lang: 'zh' }] })]
  })
  for (const [word, lang] of [['traduttore', 'it'], ['居場所', 'ja']]) {
    const result = await dict.lookupForForge(word, lang, 'zh')
    assert.equal(result.candidateMode, 'unsupported')
    assert.equal(result.source.length, 1)
    assert.deepEqual(result.candidates, [])
    assert.deepEqual(result.targets, [])
  }
})
test('dictionary evidence: CEDICT spelling pair is used for Chinese, never Japanese', async t => {
  const { dict } = fixture(t, {
    cedict: [{ word: '缘分', lang: 'zh', senses: [{ alt_of: [{ word: '緣分' }], tags: ['orthographic-pair'] }] }],
    'kaikki-zh': [entry('緣分', 'zh', 'fate')], 'kaikki-ja': [entry('居場所', 'ja', 'place')]
  })
  assert.equal((await dict.lookup('缘分', 'zh')).word, '緣分')
  assert.equal(await dict.lookup('居场所', 'ja'), null)
  assert.equal((await dict.lookup('居場所', 'ja')).word, '居場所')
})
test('dictionary evidence: exact case first, no acronym conflation, explicit form_of only and loops bounded', async t => {
  const { dict } = fixture(t, { 'kaikki-en': [
    entry('pine', 'en', 'a tree'), entry('Pine', 'en', 'a surname'), entry('us', 'en', 'object pronoun'),
    { word: 'pines', lang: 'en', senses: [{ form_of: [{ word: 'pine' }] }], etymology: 'pine + s' },
    { word: 'loop', lang: 'en', senses: [{ form_of: [{ word: 'loop' }] }] },
    { word: 'empty', lang: 'en', senses: [{ glosses: [] }] }
  ] })
  assert.equal((await dict.lookup('Pine', 'en')).senses[0], 'a surname')
  assert.equal((await dict.lookup('pines', 'en')).word, 'pine')
  for (const word of ['US', 'pining', 'loop', 'empty']) assert.equal(await dict.lookup(word, 'en'), null)
})
test('dictionary evidence: separate character etymology, five senses, d IDs, attribution and Unicode caps', async t => {
  const { dict } = fixture(t, { 'kaikki-zh': [
    entry('缘分', 'zh', 'fate'), entry('缘', 'zh', 'connection', { etymology: '糸 means silk. ' + '字'.repeat(150) }),
    { word: '分', lang: 'zh', senses: Array.from({ length: 8 }, (_, i) => ({ glosses: ['sense' + i] })), etymology: '分 etymology' }
  ] })
  assert.equal((await dict.lookup('分', 'zh')).senses.length, 5)
  const result = await dict.lookupForForge('缘分', 'zh', 'en')
  assert.equal(result.characters.length, 2)
  assert.ok(result.citations.some(c => c.role === 'character' && c.word === '缘' && c.kind === 'etymology'))
  assert.deepEqual(result.citations.map(c => c.id), result.citations.map((_, i) => 'd' + (i + 1)))
  for (const citation of result.citations) {
    assert.ok(Array.from(citation.excerpt).length <= 100)
    assert.equal(citation.type, 'dictionary'); assert.equal(citation.source, 'dictionary')
    assert.equal(citation.votes, null); assert.equal(citation.license, 'CC BY-SA 4.0')
    assert.match(citation.url, /^https:/); assert.ok(citation.attribution)
  }
})
