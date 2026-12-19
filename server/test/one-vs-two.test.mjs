import test from 'node:test'
import assert from 'node:assert/strict'
import { singlePrompt, evaluateSample, loadInputs } from '../scripts/one-vs-two.mjs'
import fs from 'node:fs'
import { systemPrompt, magicPrompt, buildMessages } from '../src/experiments/legacy/prompt.ts'

const analysis={front:'测试词',back:'test',lost:[
  {meaning:'共有义',cite:[],tangibility:'low',retained:'完全保留',gap:''},
  {meaning:'字形中的缝隙',cite:[],tangibility:'high',retained:'完全丢失',gap:'门缝的意象'}],
  chosen_lost:[1],answer:'这里是词义与译法的分析。'.repeat(25),confidence:'low'}
const candidate={lost_index:1,who_needs_it:'门缝漏光睡不着的人',magic:'银条按在门缝上，遮住漏进的光'}
const magic={candidates:[candidate,{...candidate,magic:'掌心浮现光'}],selected:0,selected_lost:1,magic:candidate.magic}
const input={word:analysis.front,source:'zh',target:'en',citations:[]}

test('单轮机械保留分析与魔法规则，只替换衔接和输出信封',()=>{
  for(const line of systemPrompt.split('\n').slice(0,-1)) {
    const rule=line.replace('本轮只做词义分析，不设计魔法。','')
    if(rule)assert.ok(singlePrompt.includes(rule),rule)
  }
  for(const line of magicPrompt.split('\n').slice(0,-1))
    if(line&&!line.startsWith('你只负责设计'))assert.ok(singlePrompt.includes(line),line)
  assert.doesNotMatch(singlePrompt,/\bcost\b|\bmirror\b|代价/)
})
test('两组复用相同校验，过滤相同坏候选；一次与两次调用输出相同',async()=>{
  const callsA=[],callsB=[]
  const a=await evaluateSample('A',input,async(stage,messages)=>{callsA.push({stage,messages});return JSON.stringify({...analysis,...magic})})
  const b=await evaluateSample('B',input,async(stage,messages)=>{callsB.push({stage,messages});return JSON.stringify(stage==='analysis'?analysis:magic)})
  assert.equal(callsA.length,1);assert.equal(callsB.length,2)
  assert.deepEqual(callsA[0].messages[1],callsB[0].messages[1])
  assert.deepEqual(a,b);assert.equal(a.filtering.rejected.length,1)
  assert.equal(a.result.answer.split('本条银条的魔法效果是：').length,2)
})
test('任一组第一轮格式失败不重试；两轮不继续魔法',async()=>{
  for(const kind of ['A','B']){let count=0;await assert.rejects(evaluateSample(kind,input,async()=>{count++;return '{'}));assert.equal(count,1)}
})
test('两组都拒绝未知引用和空选层',async()=>{
  for(const kind of ['A','B'])for(const patch of [
    {lost:analysis.lost.map(l=>({...l,cite:['unknown']}))},
    {lost:analysis.lost.map(l=>({...l,retained:'完全保留',gap:''})),chosen_lost:[]},
  ]){let count=0;await assert.rejects(evaluateSample(kind,input,async()=>{count++;return JSON.stringify({...analysis,...patch,...magic})}));assert.equal(count,1)}
})
test('合成八词输入验证两路缓存读取及请求来源一致性，不使用私有实验数据', t => {
  const words = ['时间','serendipity','加油','江湖','cozy','承认','嫁娶','雾霭']
  const citations = [{ id: 'synthetic', author: '测试作者', question: '合成测试标题',
    url: 'https://example.org/test', excerpt: '人工编写的测试摘录', context: '人工编写的测试上下文', source: 'local', type: 'Answer', votes: 0 }]
  const inputs = words.map(word => ({ word, source: 'zh', target: 'en', citations }))
  let mismatch = false
  t.mock.method(fs, 'readFileSync', path => {
    if (path === 'verification/prompt-opus/inputs.json') return JSON.stringify({ inputs: inputs.slice(0,4) })
    if (path === 'verification/vault-regen/inputs.json') return JSON.stringify({ inputs: inputs.slice(4).map(i => ({
      word: i.word, old: { frontLang: i.source, backLang: i.target }, citations: i.citations })) })
    const word = String(path).match(/甲-(.+)\.json$/)?.[1]
    assert.ok(words.includes(word))
    return JSON.stringify({ rounds: [{ stage: 'analysis', messages: [{ role: 'user',
      content: mismatch ? '{}' : buildMessages(word, 'zh', 'en', citations)[1].content }] }] })
  })
  const loaded = loadInputs()
  assert.equal(loaded.length, 8)
  assert.ok(loaded.every(i => i.citations.length && i.citations.every(c => c.context)))
  mismatch = true
  assert.throws(() => loadInputs(), /Historical citations differ/)
})
