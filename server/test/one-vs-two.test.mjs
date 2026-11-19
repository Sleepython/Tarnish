import test from 'node:test'
import assert from 'node:assert/strict'
import { singlePrompt, evaluateSample, loadInputs } from '../scripts/one-vs-two.mjs'
import { systemPrompt, magicPrompt } from '../src/prompt.ts'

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
test('八词缓存摘录可读，model-compare 来源与原请求一致',()=>{
  const inputs=loadInputs();assert.equal(inputs.length,8)
  assert.ok(inputs.every(i=>i.citations.length&&i.citations.every(c=>c.context)))
})
