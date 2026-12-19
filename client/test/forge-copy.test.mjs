import test from 'node:test'
import assert from 'node:assert/strict'
import {forgeCopy,forgeStepCopy} from '../src/lib/forge-copy.ts'
import {applyProgress,initialProgress} from '../src/lib/forge-progress.ts'

test('只有当前未完成且不在排队的步骤使用进行中文案',()=>{
  for(const step of Object.keys(forgeCopy.labels)){
    assert.equal(forgeStepCopy(step,step,[],false),forgeCopy.running[step])
    assert.equal(forgeStepCopy(step,step,[step],false),forgeCopy.labels[step])
    assert.equal(forgeStepCopy(step,step,[],true),forgeCopy.labels[step])
  }
  assert.equal(forgeStepCopy('magic','analysis',[],false),'刻入魔法')
})

test('完成结果、排队人数和重试结束仍由实际进度提供',()=>{
  let state=applyProgress(initialProgress,{type:'queued',stage:'search',dictionary:true,ahead:4})
  state=applyProgress(state,{type:'queued',stage:'search',dictionary:true,ahead:1})
  assert.equal(`${forgeCopy.queuePrefix} ${state.queuedAhead} ${forgeCopy.queueSuffix}`,'刻银师手速有限，前面还有 1 位')
  assert.equal(forgeCopy.searchResult(0),'找到 0 条参考语料')
  assert.equal(forgeCopy.analysisResult(3),'3 层丢失的意义')
  state=applyProgress(state,{type:'start',stage:'magic'})
  state=applyProgress(state,{type:'fallback',stage:'magic'})
  assert.equal(state.fallbackStage,'magic')
  state=applyProgress(state,{type:'complete',stage:'magic',magic:'看见联系'})
  assert.equal(state.fallbackStage,undefined)
  assert.equal(forgeCopy.complete,'锵锵，银条刻好了')
})

test('第一步仅在运行时按实际词典模式切换文案',()=>{
  assert.equal(forgeStepCopy('search','search',[],false,true),'正在翻词典，寻找词义线索')
  assert.equal(forgeStepCopy('search','search',[],false,false),'正在查找词语依据')
  for(const dictionary of [false,true]){
    assert.equal(forgeStepCopy('search','search',['search'],false,dictionary),'查找词语依据')
    assert.equal(forgeStepCopy('search','search',[],true,dictionary),'查找词语依据')
    assert.equal(forgeStepCopy('analysis','analysis',[],false,dictionary),'正在比较两面的意义')
  }
})
