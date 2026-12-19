import test from 'node:test'
import assert from 'node:assert/strict'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CitationRows } from '../src/components/CitationList.tsx'
import { layerSources, dictionaryEntries, citationTypeLabel } from '../src/lib/layer-sources.ts'
import { shareSource } from '../src/lib/share-card.ts'
import { purity } from '../src/lib/purity.ts'
import LayerSources from '../src/components/LayerSources.tsx'
test('段落编号引用显示完整原文，不依赖 dict_quotes 或显示 back_check 元信息',()=>{
 const segment={...dictionary,id:'d3.2',excerpt:'一条完整的长词典段落'.repeat(15)}
 const fixture={...bar,citations:[segment],metadata:{backChecks:[{layer:0,segments:['d3.2'],note:'内部说明'}]}}
 const layer={cite:['d3.2']}
 assert.equal(dictionaryEntries(layer,fixture)[0].text,segment.excerpt)
 const previous=globalThis.React
 try{
  globalThis.React=React
  const html=renderToStaticMarkup(createElement(LayerSources,{layer,bar:fixture,onReference:()=>{}}))
  assert.ok(html.includes(segment.excerpt));assert.ok(!html.includes('内部说明'))
 }finally{if(previous===undefined)delete globalThis.React;else globalThis.React=previous}
})

const dictionary = { id: 'd1', source: 'dictionary', type: 'dictionary', author: 'Wiktionary', question: '词条', excerpt: '词典原文', url: 'https://en.wiktionary.org/wiki/test', votes: 999, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' }
const zhihu = { id: '-1', source: 'local', type: 'Answer', author: '答主', excerpt: '知乎原文', question: '问题', url: 'https://www.zhihu.com/question/1', votes: 3 }
const bar = { citations: [dictionary, zhihu], lost: [{ meaning: '意义', cite: ['d1', '-1'] }], confidence: 'mid', endorse: 2, challenge: 1 }
test('来源按 source/type 判断词典，未知 d ID 不标词典；分享署名不把词典当答主', () => {
  assert.deepEqual(layerSources({ cite: ['d1'] }, bar), ['dict'])
  assert.deepEqual(layerSources(bar.lost[0], bar), ['zhihu', 'dict'])
  assert.deepEqual(layerSources({ cite: ['d999'] }, bar), ['model'])
  for (const patch of [{ source: 'local' }, { type: 'Answer' }]) assert.equal(citationTypeLabel({ ...dictionary, ...patch }), '词典')
  assert.equal(shareSource(bar), '依据：知乎（@答主） · 词典')
  assert.equal(purity(bar), purity({ ...bar, citations: [zhihu] }))
})

test('每层词典展开显示自己的逐字摘录；旧数据回退卡片摘录；React 转义原文', () => {
  const first = { cite: ['d1'], dict_quotes: { d1: '第一层逐字摘录' } }
  const second = { cite: ['d1'], dict_quotes: { d1: '<script>不同摘录</script>' } }
  assert.equal(dictionaryEntries(first, bar)[0].text, first.dict_quotes.d1)
  assert.equal(dictionaryEntries(second, bar)[0].text, second.dict_quotes.d1)
  assert.equal(dictionaryEntries({cite:['d1']}, bar)[0].text, dictionary.excerpt)
  const previous = globalThis.React
  try {
    globalThis.React = React
    const html = renderToStaticMarkup(createElement(LayerSources, {layer:second,bar}))
    assert.match(html,/&lt;script&gt;不同摘录&lt;\/script&gt;/)
    assert.doesNotMatch(html,/<script>/)
  } finally { if(previous===undefined)delete globalThis.React;else globalThis.React=previous }
})
test('词典 Citation 渲染词典标签、原文与许可，不显示赞同数', () => {
  // Root-level tsx tests use classic JSX; Vite uses the automatic JSX runtime.
  const previous = globalThis.React
  let html
  try { globalThis.React = React; html = renderToStaticMarkup(createElement(CitationRows, { rows: [dictionary] })) }
  finally { if (previous === undefined) delete globalThis.React; else globalThis.React = previous }
  assert.match(html, /词典/); assert.match(html, /Wiktionary/); assert.match(html, /词典原文/)
  assert.match(html, /CC BY-SA 4.0/); assert.doesNotMatch(html, /赞同|999|知乎搜索/)
  const entries = dictionaryEntries({ cite: ['d1'] }, bar)
  assert.equal(entries[0].source, 'Wiktionary'); assert.equal(entries[0].text, '词典原文')
})
