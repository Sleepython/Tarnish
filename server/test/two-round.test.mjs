import test from 'node:test'
import assert from 'node:assert/strict'
import { analysisSchema, magicSchema, twoRound, validateAnalysis, filterMagic } from '../src/two-round.ts'
import { generationSchema } from '../src/llm.ts'

const analysis = { front: '测试词', back: 'test', chosen_lost: [1], confidence: 'low', answer: '只有词义分析。'.repeat(45),
  lost: [{ meaning: '不选的共同意义', cite: [], tangibility: 'high', retained: '完全保留', gap: '' },
    { meaning: '两物之间的缝隙', cite: [], tangibility: 'high', retained: '完全丢失', gap: '译词不含缝隙义' }] }
const effect = { magic: '银条贴在书架上，腾出一格空隙' }
const details = {who_needs_it:'书太多放不下的读者'}
const magic = { ...effect, selected: 1, selected_lost: 1, candidates: [0,1].map(() => ({...effect, ...details, lost_index: 1})) }
const config = { provider: 'openai_compatible', model: 'fixture', base: 'https://fixture.invalid' }

test('排除译词共有义，只选合格层中具象程度最高的前两层', () => {
  assert.ok(analysisSchema.safeParse(analysis).success)
  for (const chosen_lost of [[2], [0], [1,1], []]) assert.equal(analysisSchema.safeParse({...analysis,chosen_lost}).success,false)
  const three = {...analysis, lost: ['low','high','mid'].map(tangibility => ({...analysis.lost[1],tangibility})), chosen_lost:[1,2]}
  assert.ok(analysisSchema.safeParse(three).success)
  assert.equal(analysisSchema.safeParse({...three,chosen_lost:[0,1]}).success,false)
  assert.throws(() => validateAnalysis(JSON.stringify({...analysis,lost:analysis.lost.map(l=>({...l,cite:['unknown']}))}),analysis.front,[]))
})

test('retained/gap 一致、可选部分保留，四层及索引 3 有效', () => {
  for(const patch of [{retained:'错误'},{retained:'完全保留',gap:'仍有缺失'},{retained:'完全丢失',gap:''},{retained:'部分保留',gap:' '}])
    assert.equal(analysisSchema.safeParse({...analysis,lost:[analysis.lost[0],{...analysis.lost[1],...patch}]}).success,false)
  const four={...analysis,chosen_lost:[3],lost:[analysis.lost[0],analysis.lost[0],analysis.lost[0],{...analysis.lost[1],retained:'部分保留'}]}
  assert.ok(analysisSchema.safeParse(four).success)
  assert.ok(generationSchema.safeParse({...four,...effect,selected_lost:3}).success)
  assert.equal(analysisSchema.safeParse({...four,chosen_lost:[4]}).success,false)
  assert.equal(analysisSchema.safeParse({...four,lost:[...four.lost,analysis.lost[0]]}).success,false)
})

test('候选场景必填、逐个过滤，只把选中场景传给前端',async t=>{
  for(const key of ['who_needs_it']) {
    const { [key]: omitted,...missing }=magic.candidates[0]
    for(const bad of [missing,{...magic.candidates[0],[key]:' '}])
      assert.equal(filterMagic({candidates:[bad,magic.candidates[1]]},[1]).filtering.selectedOriginalIndex,1)
  }
  await fixture(t,[analysis,magic],async()=>{
    const output=await run()
    assert.equal(output.magic.candidates[output.magic.selected].who_needs_it,details.who_needs_it)
    assert.equal(output.result.usageScenario,details.who_needs_it)
    assert.doesNotMatch(JSON.stringify(output.result),/who_needs_it|mirror|cost/)
    assert.ok(!('mirror' in output.magic.candidates[output.magic.selected]))
  })
})
test('使用场景跟随过滤后的最终候选，旧数据可缺省且不补造',async t=>{
  const valid = {...magic.candidates[1],who_needs_it:'例如，整理书架时给新书腾出空位'}
  const choices = {...magic,selected:0,candidates:[{...magic.candidates[0],magic:'掌心浮现光'},valid]}
  await fixture(t,[analysis,choices],async()=>{
    const output=await run()
    assert.equal(output.filtering.selectedOriginalIndex,1)
    assert.equal(output.result.usageScenario,valid.who_needs_it)
    assert.equal(output.result.magic,valid.magic)
  })
  assert.ok(!('usageScenario' in generationSchema.parse({...analysis,...effect})))
  assert.equal(analysisSchema.safeParse({...analysis,usageScenario:'不属于第一轮'}).success,false)
})
test('旧数据缺失选层字段或使用单索引均可读，新数据保留数组和最终选中层', () => {
  const { chosen_lost, ...old } = analysis
  const oldBar={...old,...effect,lost:old.lost.map(({meaning,cite})=>({meaning,cite}))}
  assert.ok(generationSchema.safeParse(oldBar).success)
  assert.ok(generationSchema.safeParse({...oldBar,chosen_lost:1}).success)
  const parsed=generationSchema.parse({...analysis,...effect,selected_lost:1})
  assert.deepEqual(parsed.chosen_lost,[1]); assert.equal(parsed.selected_lost,1)
})
test('confidence 缺失按引用推断，有未知引用仍拒绝', () => {
  const {confidence,...raw}=analysis
  assert.equal(validateAnalysis(JSON.stringify(raw),raw.front,[]).confidence,'low')
  const cited={...raw,lost:raw.lost.map(l=>({...l,cite:['known']}))}
  assert.equal(validateAnalysis(JSON.stringify(cited),raw.front,[{id:'known'}]).confidence,'mid')
  assert.throws(()=>validateAnalysis(JSON.stringify(cited),raw.front,[]),/未知引用/)
})
test('铭文长度、禁用词及选中候选一致性', () => {
  assert.ok(magicSchema.safeParse(magic).success)
  for(const patch of [{magic:'字'.repeat(31)},{magic:'掌心浮现一道光'}, {magic:'先发光。然后消失。'}]) {
    const e={...effect,...patch};assert.equal(magicSchema.safeParse({...magic,...e,candidates:[0,1].map(()=>({...e,...details,lost_index:1}))}).success,false)
  }
  assert.equal(magicSchema.safeParse({...magic,magic:'不一致'}).success,false)
  assert.equal(magicSchema.safeParse({...magic,selected_lost:0}).success,false)
})

test('cost 可省略，旧 cost 原文保留且不再检查长度或禁词', () => {
  assert.ok(!('cost' in generationSchema.parse({...analysis,...effect})))
  for (const cost of ['', '掌心'.repeat(30), '离开即失效'])
    assert.equal(generationSchema.parse({...analysis,...effect,cost}).cost,cost)
})

async function fixture(t, responses, run) {
  const env=process.env.LLM_API_KEY;process.env.LLM_API_KEY='fixture';const calls=[]
  t.mock.method(globalThis,'fetch',async(_url,init)=>{
    calls.push(JSON.parse(init.body));const value=responses[calls.length-1]
    if(value instanceof Error)throw value
    assert.notEqual(value,undefined,'不得进行额外调用')
    return Response.json({choices:[{message:{content:typeof value==='string'?value:JSON.stringify(value)}}]})
  })
  try {await run(calls)} finally {if(env===undefined)delete process.env.LLM_API_KEY;else process.env.LLM_API_KEY=env}
}
const run=()=>twoRound(config,analysis.front,'zh','en',[],null)
test('第二轮只见选中层与标签，旧魔法移除、固定尾句一次', async t => {
  await fixture(t,[{...analysis,answer:analysis.answer+'魔法效果是旧效果。'},magic],async calls=>{
    const output=await run();assert.equal(calls.length,2)
    assert.deepEqual(JSON.parse(calls[1].messages[1].content),{front:'测试词',back:'test',chosen_lost:[{index:1,meaning:'两物之间的缝隙',gap:'译词不含缝隙义'}]})
    assert.doesNotMatch(calls[1].messages[1].content,/不选的共同意义|answer|citations|absence_reason/)
    assert.doesNotMatch(output.result.answer,/旧效果/)
    assert.equal(output.result.answer.split('本条银条的魔法效果是：').length,2)
    assert.ok(output.result.answer.endsWith(effect.magic));assert.equal(output.result.selected_lost,1)
  })
})
for(const [name,first] of [['JSON 解析失败','{'],['缺失必填字段',{}]]) {
  test(name+'首轮只重试一次且修复后进入第二轮',async t=>fixture(t,[first,analysis,magic],async calls=>{
    await run();assert.equal(calls.length,3);assert.match(calls[1].messages.at(-1).content,/唯一一次格式重试/)
  }))
}
test('连续格式失败两次停止，不进入第二轮',async t=>fixture(t,['{','{'],async calls=>{
  await assert.rejects(run());assert.equal(calls.length,2)
}))
test('缺 confidence 不重试',async t=>{
  const {confidence,...raw}=analysis
  await fixture(t,[raw,magic],async calls=>{const out=await run();assert.equal(calls.length,2);assert.equal(out.result.confidence,'low')})
})
test('语义校验失败不做格式重试',async t=>fixture(t,[{...analysis,chosen_lost:[0]}],async calls=>{
  await assert.rejects(run());assert.equal(calls.length,1)
}))
test('传输失败不做格式重试',async t=>fixture(t,[new Error('network')],async calls=>{
  await assert.rejects(run());assert.equal(calls.length,1)
}))
test('无合格层停止，无第二轮调用',async t=>fixture(t,[{...analysis,chosen_lost:[],lost:analysis.lost.map(l=>({...l,retained:'完全保留',gap:''}))}],async calls=>{
  await assert.rejects(run(),/没有尚有意义丢失/);assert.equal(calls.length,1)
}))
test('两层各两个候选，记录最终来源层',async t=>{
  const first={...analysis,chosen_lost:[0,1],lost:analysis.lost.map(l=>({...l,retained:'部分保留',gap:'仍有缺失'}))}
  const second={...magic,candidates:[0,0,1,1].map(lost_index=>({...effect,...details,lost_index})),selected:2}
  await fixture(t,[first,second],async calls=>{const out=await run();assert.equal(out.result.selected_lost,1);assert.equal(calls.length,2)})
})
test('逐个过滤，模型选中项有效则保留，不因其他候选违规失败', () => {
  const raw={...magic,candidates:[{...magic.candidates[0],magic:'掌心浮现光'},magic.candidates[1]]}
  const out=filterMagic(raw,[1]);assert.equal(out.magic.candidates.length,1)
  assert.equal(out.filtering.selectedOriginalIndex,1);assert.equal(out.filtering.rejected.length,1)
})
test('选中项违规时取首个合格项，记录原始索引，不追加模型调用',async t=>{
  const raw={...magic,selected:0,candidates:[{...magic.candidates[0],magic:'掌心发光'},magic.candidates[1]]}
  await fixture(t,[analysis,raw],async calls=>{const out=await run();assert.equal(calls.length,2);assert.equal(out.filtering.selectedOriginalIndex,1)})
})
test('未选层、空字段、超长与禁词候选分别过滤；全无合格项才失败', () => {
  for(const bad of [{...magic.candidates[0],lost_index:0},{...magic.candidates[0],magic:''},{...magic.candidates[0],magic:'字'.repeat(31)}]){
    const out=filterMagic({...magic,candidates:[bad,magic.candidates[1]]},[1]);assert.equal(out.magic.candidates.length,1)
  }
  assert.throws(()=>filterMagic({...magic,candidates:magic.candidates.map(c=>({...c,magic:'指尖发光'}))},[1]),/所有魔法候选/)
})

test('第二轮只给 candidates、漏 selected 时仍保留首个合格候选', () => {
  const out=filterMagic({candidates:[{...magic.candidates[0],magic:'掌心发光'},magic.candidates[1]]},[1])
  assert.equal(out.filtering.originalSelected,null)
  assert.equal(out.filtering.selectedOriginalIndex,1)
  assert.equal(out.magic.magic,effect.magic)
})
