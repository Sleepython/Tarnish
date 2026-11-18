import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMessages } from '../src/prompt.ts'
import { complete, validateContent, finishAnswer } from '../src/llm.ts'
import { ZhihuClient } from '../src/zhihu/client.ts'
import { MemoryCache } from '../src/stores/browser.ts'

const word = '缘分'
const citations = [{ id: '-9007199254740999', author: '测试', question: '测试', excerpt: '短摘录', context: '测试用的完整上下文' }]
const bar = { front: word, back: 'affinity', confidence: 'mid', magic: '相遇', cost: '遗忘',
  lost: [{ meaning: '相遇', cite: [citations[0].id] }, { meaning: '亲疏', cite: ['unknown'] }],
  answer: '字'.repeat(380) }

test('直答仅传三个字段；仅解析 content，剥离围栏，精确保留字符串 ID', async () => {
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
  const text = await complete({ provider: 'zhida', model: 'zhida-fast-1p5' }, messages, client)
  const parsed = validateContent(text, word, citations)
  assert.equal(parsed.valid, true)
  assert.equal(parsed.citeCount, 2)
  assert.deepEqual(parsed.unknownIds, ['unknown'])
  assert.deepEqual(parsed.result.lost.map(l => l.cite), [[citations[0].id], []])
  assert.equal(parsed.result.confidence, 'low')
})

test('自然语言、前词不符和过短正文分别报告失败', () => {
  assert.equal(validateContent('缘分是一种关系', word, citations).valid, false)
  assert.equal(validateContent(JSON.stringify({ ...bar, front: '缘' }), word, citations).valid, false)
  assert.equal(validateContent(JSON.stringify({ ...bar, answer: '短' }), word, citations).valid, false)
})

test('允许无出处的层，已有魔法尾句只保留一次', () => {
  const data = { ...bar, lost: bar.lost.map(l => ({ ...l, cite: [] })),
    answer: bar.answer + '。这根银条的魔法效果是：旧效果。' }
  const parsed = validateContent(JSON.stringify(data), word, [])
  assert.ok(parsed.valid)
  assert.deepEqual(parsed.result.lost.map(l => l.cite), [[], []])
  assert.equal(parsed.result.answer, bar.answer + '。\n\n本条银条的魔法效果是：' + bar.magic)
  assert.equal(finishAnswer(parsed.result.answer, bar.magic), parsed.result.answer)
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

test('answer 原文与定稿均以 800 字为上限，501–800 只告警一次', t => {
  const warn = t.mock.method(console, 'warn', () => {})
  const ending = '本条银条的魔法效果是：' + bar.magic
  const check = answer => validateContent(JSON.stringify({ ...bar, answer }), word, citations)
  for (const n of [500, 501, 800, 801]) {
    const before = warn.mock.callCount()
    assert.equal(check('字'.repeat(n - ending.length) + ending).valid, n <= 800)
    assert.equal(warn.mock.callCount() - before, Number(n > 500 && n <= 800))
  }
  assert.equal(check('字'.repeat(800)).valid, false) // 追加固定结尾后超限
})

test('answer 200 字下限：199 失败，200–299 警告通过，300 不警告', t => {
  const warn = t.mock.method(console, 'warn', () => {})
  for (const n of [199, 200, 299, 300]) {
    const before = warn.mock.callCount()
    const result = validateContent(JSON.stringify({ ...bar, answer: ' 字\n'.repeat(n) }), word, citations)
    assert.equal(result.valid, n >= 200)
    assert.equal(warn.mock.callCount() - before, Number(n >= 200 && n < 300))
  }
  assert.equal(validateContent(JSON.stringify({ ...bar, answer: '🌿'.repeat(199) }), word, citations).valid, false)
  assert.equal(validateContent(JSON.stringify({ ...bar, answer: '🌿'.repeat(200) }), word, citations).valid, true)
})
