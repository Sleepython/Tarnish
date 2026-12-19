import test from 'node:test'
import assert from 'node:assert/strict'
import {applyProgress,initialProgress,validProgress} from '../src/lib/forge-progress.ts'
import {readForgeStream} from '../src/lib/forge-stream.ts'
test('排队在第一步之前显示、更新人数、轮到后清除',()=>{
 const event={type:'queued',stage:'search',ahead:4,dictionary:true}
 assert.equal(validProgress(event),true)
 let state=applyProgress(initialProgress,event)
 assert.equal(state.started,true);assert.deepEqual(state.completed,[]);assert.equal(state.queuedAhead,4)
 state=applyProgress(state,{...event,ahead:1});assert.equal(state.queuedAhead,1)
 state=applyProgress(state,{type:'start',stage:'search',dictionary:true});assert.equal(state.queuedAhead,undefined)
 for(const ahead of [-1,1.5,'2'])assert.equal(validProgress({...event,ahead}),false)
})
test('步骤由事件推进，重试不倒退，保留已收到译词和意义',()=>{
 let state=applyProgress(initialProgress,{type:'start',stage:'search',dictionary:true})
 state=applyProgress(state,{type:'complete',stage:'search',count:0})
 state=applyProgress(state,{type:'complete',stage:'select-back',back:'fate'})
 state=applyProgress(state,{type:'complete',stage:'analysis',back:'fate',lost:[{meaning:'关系'}]})
 state=applyProgress(state,{type:'start',stage:'magic'})
 state=applyProgress(state,{type:'fallback',stage:'magic'})
 state=applyProgress(state,{type:'start',stage:'analysis'})
 assert.equal(state.stage,'magic');assert.equal(state.back,'fate');assert.equal(state.count,0)
 assert.equal(state.lost[0].meaning,'关系')
 assert.equal(state.fallbackStage,'magic')
 state=applyProgress(state,{type:'complete',stage:'analysis',back:'fate',lost:[{meaning:'关系'}]})
 assert.equal(state.fallbackStage,'magic','其他阶段完成不能清除当前失败提示')
 state=applyProgress(state,{type:'complete',stage:'magic',magic:'看见联系'})
 assert.equal(state.fallbackStage,undefined,'出问题的步骤完成立即清除提示')
})
test('缓存只发result不播放进度；未知或畸形事件忽略',async()=>{
 const stages=[],progress=[]
 const res=new Response('event: progress\ndata: {"type":"complete","stage":"analysis","back":"x","lost":null}\n\nevent: result\ndata: {"id":"cache","fromCache":true}\n\n',{headers:{'Content-Type':'text/event-stream'}})
 assert.equal((await readForgeStream(res,s=>stages.push(s),e=>progress.push(e))).fromCache,true)
 assert.deepEqual(stages,[]);assert.deepEqual(progress,[])
 assert.equal(validProgress({type:'complete',stage:'search',count:-1}),false)
})
