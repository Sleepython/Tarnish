import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMessages } from '../src/prompt.ts'
import { complete, validateContent, generationSchema } from '../src/llm.ts'
import { ZhihuClient } from '../src/zhihu/client.ts'
import { MemoryCache } from '../src/stores/browser.ts'

const word = '缘分'
const citations = [{ id: '-9007199254740999', author: '测试', question: '测试', excerpt: '短摘录', context: '测试用的完整上下文' }]
const bar = { front: word, back: 'affinity', confidence: 'mid', magic: '相遇', cost: '遗忘',
  lost: [{ meaning: '相遇', cite: [citations[0].id] }, { meaning: '亲疏', cite: ['unknown'] }],
  answer: '字'.repeat(380) }

test('保留的直答客户端协议可独立 mock；生成入口拒绝直答；旧文本解析精确保留 ID', async () => {
  const messages = buildMessages(word, 'zh', 'en', citations)
  assert.ok(messages[1].content.includes(citations[0].context))
  assert.ok(!messages[1].content.includes(citations[0].excerpt))
  const client = new ZhihuClient('fixture', new MemoryCache(), async (url, req) => {
    assert.equal(url, 'https://developer.zhihu.com/v1/chat/completions')
    assert.deepEqual(JSON.parse(req.body), { model: 'zhida-fast-1p5', messages, stream: false })
    assert.equal(req.headers.Authorization, 'Bearer fixture')
    assert.match(req.headers['X-Request-Timestamp'], /^\d{10}$/)
    return Response.json({ choices: [{ message: { content: '```json\n' + JSON.stringify(bar) + '\n```', reasoning_content: 'discard' } }] })
  })
  await assert.rejects(complete({ provider: 'zhida', model: 'zhida-fast-1p5' }, messages, client), /不再调用知乎直答/)
  const reply = await client.chat('zhida-fast-1p5', messages)
  const text = reply.choices[0].message.content
  const parsed = validateContent(text, word, citations)
  assert.equal(parsed.valid, true)
  assert.equal(parsed.citeCount, 2)
  assert.deepEqual(parsed.unknownIds, ['unknown'])
  assert.deepEqual(parsed.result.lost.map(l => l.cite), [[citations[0].id], []])
  assert.equal(parsed.result.confidence, 'low')
})

test('自然语言与前词不符失败，短 answer 不再参与校验', () => {
  assert.equal(validateContent('缘分是一种关系', word, citations).valid, false)
  assert.equal(validateContent(JSON.stringify({ ...bar, front: '缘' }), word, citations).valid, false)
  assert.equal(validateContent(JSON.stringify({ ...bar, answer: '短' }), word, citations).valid, true)
})

test('允许无出处的层，新结果不包含 answer 或固定尾句', () => {
  const data = { ...bar, lost: bar.lost.map(l => ({ ...l, cite: [] })),
    answer: bar.answer + '。这根银条的魔法效果是：旧效果。' }
  const parsed = validateContent(JSON.stringify(data), word, [])
  assert.ok(parsed.valid)
  assert.deepEqual(parsed.result.lost.map(l => l.cite), [[], []])
  assert.equal('answer' in parsed.result,false)
})

test('直答 30001 不重试，不当作模型文本', async () => {
  let calls = 0
  const client = new ZhihuClient('fixture', new MemoryCache(), async () => {
    calls++
    return Response.json({ Code: 30001 })
  })
  await assert.rejects(() => client.chat('zhida-fast-1p5', []), e => e.limited === true)
  assert.equal(calls, 1)
})

test('旧 answer 任意长度可读取；新结果不保留该字段',()=>{
 for(const n of [0,199,200,299,300,500,501,800,801]){
  const old={...bar,answer:'字'.repeat(n)}
  assert.equal(generationSchema.parse(old).answer,old.answer)
  const checked=validateContent(JSON.stringify(old),word,citations)
  assert.equal(checked.valid,true);assert.equal('answer' in checked.result,false)
 }
})
test('没有 answer 的银条通过校验，旧 answer 输入不被修改',()=>{
 const {answer,...current}=bar
 assert.equal(validateContent(JSON.stringify(current),word,citations).valid,true)
 const before=JSON.stringify(bar);validateContent(before,word,citations)
 assert.equal(JSON.stringify(bar),before)
})
