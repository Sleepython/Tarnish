import test from 'node:test'
import assert from 'node:assert/strict'
import { boundedDictionaryText, proseEtymology, specialistSense } from '../src/retrievers/dictionary-text.ts'
import { compactDictionaryEvidence, emptyDictionary, firstRoundCitations } from '../src/retrievers/forge-evidence.ts'

test('dictionary cards cut only complete sentences/semicolons, not abbreviations or inside parentheses', () => {
  assert.equal(boundedDictionaryText('First sentence. ' + 'x'.repeat(200), 40), 'First sentence.')
  assert.equal(boundedDictionaryText('edge; border; ' + 'x'.repeat(200), 30), 'edge; border')
  assert.equal(boundedDictionaryText('Kinship;  ', 100), 'Kinship')
  assert.equal(boundedDictionaryText('A complete sentence.；', 100), 'A complete sentence.')
  assert.equal(boundedDictionaryText('完整句。' + '字'.repeat(300), 100), '完整句。')
  assert.equal(boundedDictionaryText('无断点'.repeat(100), 100), '')
  assert.equal(boundedDictionaryText('An item (a; ' + 'x'.repeat(100) + ').', 20), '')
  assert.equal(boundedDictionaryText('e.g. ' + 'x'.repeat(200), 30), '')
  assert.equal(boundedDictionaryText('“完整引用；里面不切”' + '字'.repeat(300), 100), '')
  assert.equal(boundedDictionaryText('🙂。' + 'x'.repeat(200), 2), '🙂。')
  assert.equal(proseEtymology('Etymology tree\nEnglish example\nFrom Latin. Coined later.'), 'From Latin. Coined later.')
  assert.equal(proseEtymology('Simplified from 緣 (糹 → 纟).'), '')
})

test('specialist metadata excludes named disciplines but not ordinary grammatical tags', () => {
  for (const domain of ['mathematics', 'law', 'computing', 'medicine', 'biology', 'chemistry', 'physics', 'linguistics', 'grammar', 'computer science', 'Music']) assert.equal(specialistSense([domain]), true, domain)
  assert.equal(specialistSense(['countable', 'transitive', 'masculine']), false)
})

test('Chinese candidate from CEDICT labels its English gloss language explicitly', () => {
  const evidence = { ...emptyDictionary(), candidates: [{ word: '偶然性', candidateSource: 'cedict-reverse' }],
    targets: [{ word: '偶然性', lang: 'zh', source: 'cedict', senses: ['chance', 'serendipity'], url: 'https://www.mdbg.net/' }] }
  assert.equal(compactDictionaryEvidence(evidence)[0].question, '候选译词「偶然性」的英文释义（CC-CEDICT）')
  evidence.targets[0].source = 'wiktionary'
  assert.equal(compactDictionaryEvidence(evidence)[0].question, '候选译词「偶然性」的中文常用义项')
})

test('card ownership, common senses, first senses before glyph explanations, and omission not half sentences', () => {
  const entry = (word, extra = {}) => ({ word, lang: 'zh', source: 'wiktionary', url: 'https://en.wiktionary.org/wiki/' + word, senses: ['edge; border'], ...extra })
  const e = { ...emptyDictionary(), source: [entry('缘分')],
    characters: [entry('緣', { etymology: 'X'.repeat(300) }), entry('分', { senses: ['to divide; to separate'], etymology: 'Knife separates.' })],
    candidates: [{ word: 'fate', via: 'gloss', candidateSource: 'gloss' }],
    targets: [entry('fate', { lang: 'en', senses: ['[archaic] old meaning'], commonSenses: ['Common meaning.', 'Second meaning.', 'Third meaning.', 'Fourth meaning.'] })] }
  const cards = compactDictionaryEvidence(e)
  assert.equal(cards.length, 3)
  assert.equal(cards[0].question, '原词「缘分」的释义（说明原词，不是译词）')
  assert.match(cards[1].context, /^单字现代义项（词典第一条，不等于本义）：\n緣：edge; border\n分：to divide; to separate/)
  assert.ok(!cards[1].context.includes('XXX'))
  assert.match(cards[1].context, /Knife separates\.$/)
  assert.equal(cards[2].question, '候选译词「fate」的英语常用义项')
  assert.equal(cards[2].context, 'Common meaning.；Second meaning.；Third meaning.')
  assert.ok(!cards[2].context.includes('old meaning'))
  assert.deepEqual(firstRoundCitations([{ ...cards[0], context: 'x'.repeat(300) }]), [])
})
