import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../src/generation.ts'
import { BrowserStore } from '../src/stores/browser.ts'
import { ZhihuClient } from '../src/zhihu/client.ts'
import { DailyLimitError, reserveForge } from '../src/daily-limit.ts'

const valid = { front: '回退测试', back: 'fallback', confidence: 'low', lost: [
  { meaning: '一层', cite: [] }, { meaning: '二层', cite: [] },
], magic: '相遇', cost: '等待', answer: '验证正文。'.repeat(70) }
const response = content => Response.json({ choices: [{ message: { content } }] })

test('主模型 HTTP/超时/空响应/Zod 失败均只降级一套两轮流程，记录实际 provider', async t => {
  const env = { ...process.env }
  Object.assign(process.env, { LLM_PROVIDER: 'openai_compatible', LLM_BASE_URL: 'https://api.deepseek.com',
    LLM_MODEL: 'deepseek-flash', LLM_API_KEY: 'fixture', FALLBACK_PROVIDER: 'zhida', FORGE_DAILY_LIMIT: '100' })
  try {
    for (const failure of ['http', 'timeout', 'blank', 'zod']) {
      const store = new BrowserStore()
      let primary = 0, fallback = 0
      const mock = t.mock.method(globalThis, 'fetch', async (_url, init) => {
        primary++
        const body = JSON.parse(init.body)
        assert.equal(body.temperature, 0.5)
        assert.deepEqual(body.response_format, { type: 'json_object' })
        assert.deepEqual(body.thinking, { type: 'disabled' })
        if (failure === 'timeout') throw new DOMException('timeout', 'TimeoutError')
        if (failure === 'http') return new Response('', { status: 503 })
        return response(failure === 'blank' ? '   ' : '{"front":"回退测试"}')
      })
      const client = new ZhihuClient('fixture', store.searchCache, async (_url, init) => {
        fallback++
        assert.deepEqual(Object.keys(JSON.parse(init.body)).sort(), ['messages', 'model', 'stream'])
        return response(JSON.stringify(fallback === 1 ? {
          front: valid.front, back: valid.back, confidence: valid.confidence, answer: valid.answer,
          lost: valid.lost.map(l => ({ ...l, tangibility: 'high', retained: '完全丢失', gap: '测试理由' })), chosen_lost: [0,1],
        } : { magic: '持银条让两人相遇', cost: '遗忘一次相遇', selected: 0, selected_lost: 0,
          candidates: [0,0,1,1].map(lost_index => ({lost_index, who_needs_it: '想见亲人的旅者', mirror: '给出相遇拿走相遇记忆', magic: '持银条让两人相遇', cost: '遗忘一次相遇'})) }))
      })
      const result = await generate({ word: valid.front, sourceLang: 'zh', targetLang: 'en' }, store,
        { client, retriever: { search: async () => [] } })
      assert.equal(primary, ['zod', 'blank'].includes(failure) ? 2 : 1)
      assert.equal(fallback, 2)
      assert.equal(result.provider, 'zhida')
      assert.ok(result.result)
      assert.equal(result.timedOut, false)
      assert.deepEqual(result.attempts.map(a => a.provider), ['openai_compatible', 'zhida'])
      mock.mock.restore()
    }
  } finally { process.env = env }
})

test('降级 30001 立即停止；每日上限并发预留不超额；演示缓存不占次数', async t => {
  const env = { ...process.env }
  Object.assign(process.env, { LLM_PROVIDER: 'openai_compatible', LLM_BASE_URL: 'https://api.deepseek.com',
    LLM_MODEL: 'deepseek-flash', LLM_API_KEY: 'fixture', FALLBACK_PROVIDER: 'zhida', FORGE_DAILY_LIMIT: '1' })
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 500 }))
  try {
    const store = new BrowserStore()
    let calls = 0
    const client = new ZhihuClient('fixture', store.searchCache, async () => {
      calls++
      return Response.json({ Code: 30001 })
    })
    const record = await generate({ word: valid.front, sourceLang: 'zh', targetLang: 'en' }, store,
      { client, retriever: { search: async () => [] } })
    assert.equal(calls, 1)
    assert.ok(record.limited)
    assert.equal(record.result, null)
    await assert.rejects(reserveForge(store.forgeCache), DailyLimitError)
    const demo = await generate({ word: '居場所', sourceLang: 'other', targetLang: 'zh' }, store,
      { client, retriever: { search: async () => { throw Error('缓存不应检索') } } })
    assert.equal(demo.result.front, '居場所')
    assert.equal(demo.fromCache, true)
    const newStore = new BrowserStore()
    const reservations = await Promise.allSettled(Array.from({ length: 3 }, () => reserveForge(newStore.forgeCache)))
    assert.equal(reservations.filter(r => r.status === 'fulfilled').length, 1)
  } finally { process.env = env }
})
