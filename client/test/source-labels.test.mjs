import test from 'node:test'
import assert from 'node:assert/strict'
import { layerSources, magicLayerIndex, dictionaryEntries } from '../src/lib/layer-sources.ts'
import { shareSource, shareMeanings } from '../src/lib/share-card.ts'
import { purity, isCracked } from '../src/lib/purity.ts'

const citation = { id: '-123', author: '作者', votes: 10, source: 'local' }
const bar = { citations: [citation], lost: [{ meaning: '具体意象', cite: [] }], endorse: 0, challenge: 0, confidence: 'mid' }

test('来源：空引用、无法定位、词典、混合、隐藏', () => {
  for (const [layer, expected] of [
    [{ cite: [] }, ['model']], [{ cite: ['missing'] }, ['model']],
    [{ cite: ['dict:pine'] }, ['dict']], [{ cite: ['dict:pine','-123'] }, ['zhihu','dict']],
    [{ cite: ['-123'] }, ['zhihu']], [{ cite: ['dict:pine','-123'], hidden: true }, []],
  ]) assert.deepEqual(layerSources(layer, bar), expected)
  for (const source of ['zhihu_search','knowledge','local']) assert.deepEqual(layerSources({ cite: ['-123'] }, { citations: [{...citation,source}] }), ['zhihu'])
})
test('隐藏层不显示或计入分享依据，全隐藏时不虚构来源', () => {
  const hidden = { ...bar, selected_lost: 0, lost: [
    { meaning: '秘密层', cite: ['-123'], hidden: true }, { meaning: '可见层', cite: ['dict:pine'] },
  ] }
  assert.equal(magicLayerIndex(hidden), 1)
  assert.deepEqual(shareMeanings(hidden), ['可见层'])
  assert.equal(shareSource(hidden), '依据：词典')
  hidden.lost[1].hidden = true
  assert.equal(magicLayerIndex(hidden), undefined)
  assert.deepEqual(shareMeanings(hidden), [])
  assert.equal(shareSource(hidden), '依据：暂无可展示的依据')
})
test('分享依据按知乎、词典顺序；无法定位引用按大模型处理', () => {
  const withCite = cite => ({ ...bar, lost: [{meaning:'意思', cite}] })
  assert.equal(shareSource(withCite([])), '依据：大模型')
  assert.equal(shareSource(withCite(['missing'])), '依据：大模型')
  assert.equal(shareSource(withCite(['dict:pine'])), '依据：词典')
  assert.equal(shareSource(withCite(['dict:pine', '-123'])), '依据：知乎（@作者 等 1 位答主） · 词典')
})
test('成色先截在 0–100，再按 low 减 20，引用数量无影响', () => {
  assert.equal(purity(bar),70)
  assert.equal(purity({...bar,citations:[]}),70)
  assert.equal(purity({...bar,citations:Array(100).fill(citation)}),70)
  assert.equal(purity({...bar,endorse:3,challenge:2}),69)
  assert.equal(purity({...bar,confidence:'low'}),50)
  assert.equal(purity({...bar,endorse:100,confidence:'low'}),80)
  assert.equal(purity({...bar,endorse:100}),100)
  assert.equal(purity({...bar,challenge:100,confidence:'low'}),0)
  assert.equal(purity({...bar,challenge:8,confidence:'low'}),0)
})
test('裂纹仍需质疑至少 3 次且超过认可', () => {
  assert.equal(isCracked({...bar,challenge:2}),false)
  assert.equal(isCracked({...bar,challenge:3}),true)
  assert.equal(isCracked({...bar,challenge:3,endorse:3}),false)
})
test('词典只显示对应条目，文本保持纯文本，链接只允许 HTTP(S)', () => {
  const entry = { id:'dict:pine', text:'<script>原文</script>', source:'Wiktionary', url:'https://example.org/pine', licenseUrl:'javascript:alert(1)' }
  const entries = dictionaryEntries({cite:['dict:pine']},{...bar,dictionaryEvidence:[entry,{...entry,id:'dict:other'}]})
  assert.equal(entries.length,1)
  assert.equal(entries[0].text,entry.text)
  assert.equal(entries[0].licenseUrl,undefined)
  assert.equal(dictionaryEntries({cite:['dict:pine']},{...bar,dictionaryEvidence:{'dict:pine':entry}}).length,1)
  assert.deepEqual(dictionaryEntries({cite:['dict:pine']},{...bar,dictionaryEvidence:'unrecognized'}),[])
})
