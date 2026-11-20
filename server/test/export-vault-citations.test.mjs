import test from 'node:test'
import assert from 'node:assert/strict'
import {inputs,groups,guardedSender,projectCitation} from '../scripts/export-vault-citations.mjs'
import {CombinedRetriever} from '../src/retrievers/index.ts'
import {ZhihuClient} from '../src/zhihu/client.ts'
const state=()=>({stopped:false,stopReason:null,searchCalls:0,knowledgeCalls:0,requests:[],current:{word:'测试'}})
test('100 词按语言对顺序，引用仅含用户要求的字段',()=>{
  assert.equal(inputs.length,100);assert.deepEqual(groups.map(g=>g[2].split('、').length),[40,15,20,10,5,10])
  assert.equal(inputs[0].word,'江湖');assert.equal(inputs[99].word,'mamihlapinatapai')
  assert.deepEqual(Object.keys(projectCitation({id:'1',type:'Answer',author:'a',question:'q',url:'u',excerpt:'e',votes:0,source:'local',context:'private',keywords:[]})),
    ['id','type','author','question','url','excerpt','votes','source'])
})
test('30001 停止当前组合检索及所有后续请求，不调用知识库或模型',async()=>{
  const s=state();let n=0;const send=guardedSender(s,()=>{},async()=>{n++;return Response.json({Code:30001})})
  const client=new ZhihuClient('fixture',{get:async()=>undefined,put:async()=>{}},send)
  await assert.rejects(new CombinedRetriever(client,'fixture-kb').search('测试','zh','en',true),e=>e.limited)
  assert.equal(n,1);assert.equal(s.searchCalls,1);assert.equal(s.knowledgeCalls,0);assert.equal(s.stopReason,'30001')
  await assert.rejects(client.search('测试 英语'),e=>e.limited);assert.equal(n,1)
  await assert.rejects(client.chat('zhida-fast-1p5',[]),/检索之外/);assert.equal(n,1)
})
test('有效搜索缓存不消耗调用；300 次预算在请求前拦截',async()=>{
  const s=state();let n=0
  const send=guardedSender(s,()=>{},async()=>{n++;return Response.json({Code:0,Data:{Items:[]}})})
  const client=new ZhihuClient('fixture',{get:async()=>({expiresAt:Date.now()+10000,data:{Items:[]}}),put:async()=>{}},send)
  await client.search('测试 翻译');assert.equal(n,0);assert.equal(s.searchCalls,0)
  s.searchCalls=300
  await assert.rejects(send('https://developer.zhihu.com/api/v1/content/zhihu_search?Query=x&Count=10',{}),e=>e.limited)
  assert.equal(n,0);assert.equal(s.stopReason,'search-budget')
})
