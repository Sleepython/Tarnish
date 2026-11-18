import test from 'node:test'
import assert from 'node:assert/strict'
import { analysisSchema, magicSchema, twoRound, validateAnalysis } from '../src/two-round.ts'
import { generationSchema } from '../src/llm.ts'

const analysis = { front: '测试词', back: 'test', chosen_lost: 1, confidence: 'low', answer: '只有词义分析。'.repeat(45),
  lost: [{ meaning: '不选的抽象关系', cite: [], tangibility: 'low' }, { meaning: '两物之间的缝隙', cite: [], tangibility: 'high' }] }
const effect = { magic: '能让拥挤书架腾出一格空隙', cost: '忘记一本书的位置' }
const magic = { ...effect, selected: 1, candidates: [effect, effect, effect] }
const config = { provider: 'openai_compatible', model: 'fixture', base: 'https://fixture.invalid' }

test('索引范围、高具象优先、未知引用和旧结构兼容', () => {
  assert.ok(analysisSchema.safeParse(analysis).success)
  assert.equal(analysisSchema.safeParse({ ...analysis, chosen_lost: 2 }).success, false)
  assert.equal(analysisSchema.safeParse({ ...analysis, chosen_lost: 0 }).success, false)
  assert.throws(() => validateAnalysis(JSON.stringify({ ...analysis, lost: analysis.lost.map(l => ({ ...l, cite: ['missing'] })) }), analysis.front, []))
  const { chosen_lost, ...old } = analysis
  assert.ok(generationSchema.safeParse({ ...old, ...effect, lost: old.lost.map(({ tangibility, ...l }) => l) }).success)
})
test('铭文限制按 Unicode 计数；长度、禁用词、三候选及一致性', () => {
  assert.ok(magicSchema.safeParse(magic).success)
  for (const patch of [{magic: '字'.repeat(31)}, {cost: '字'.repeat(21)}, {magic:'掌心浮现一道光'}, {magic:'先发光。然后消失。'}]) {
    const e = {...effect, ...patch}; assert.equal(magicSchema.safeParse({...magic,...e,candidates:[e,e,e]}).success,false)
  }
  assert.equal(magicSchema.safeParse({...magic,magic:'不一致'}).success,false)
  assert.equal(magicSchema.safeParse({...magic,candidates:[effect,effect]}).success,false)
})
test('两次调用、第二轮只见选中层与标签，分析中旧魔法被移除，固定尾句只一次', async t => {
  const previous = process.env.LLM_API_KEY; process.env.LLM_API_KEY='fixture'
  const calls=[]
  t.mock.method(globalThis,'fetch',async(_url,init)=>{
    const body=JSON.parse(init.body);calls.push(body)
    return Response.json({choices:[{message:{content:'```json\n'+JSON.stringify(calls.length===1?{...analysis,answer:analysis.answer+'魔法效果是旧效果。'}:magic)+'\n```'}}]})
  })
  try {
    const output=await twoRound(config,analysis.front,'zh','en',[],null)
    assert.equal(calls.length,2)
    assert.deepEqual(JSON.parse(calls[1].messages[1].content),{front:'测试词',back:'test',chosen_lost:'两物之间的缝隙'})
    assert.doesNotMatch(calls[1].messages[1].content,/不选的抽象关系|answer|citations/)
    assert.doesNotMatch(output.result.answer,/旧效果/)
    assert.equal(output.result.answer.split('本条银条的魔法效果是：').length,2)
    assert.ok(output.result.answer.endsWith(effect.magic))
    assert.equal(output.result.chosen_lost,1)
  } finally { if(previous===undefined)delete process.env.LLM_API_KEY;else process.env.LLM_API_KEY=previous }
})
test('首轮校验失败立即停止，不消耗第二轮或重试', async t => {
  const previous=process.env.LLM_API_KEY;process.env.LLM_API_KEY='fixture';let calls=0
  t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({choices:[{message:{content:'{}'}}]})})
  try {await assert.rejects(twoRound(config,analysis.front,'zh','en',[],null));assert.equal(calls,1)}
  finally {if(previous===undefined)delete process.env.LLM_API_KEY;else process.env.LLM_API_KEY=previous}
})
