import test from 'node:test'
import assert from 'node:assert/strict'
import { requestCompletion, tariff } from '../scripts/one-vs-two-deepseek.mjs'

test('DeepSeek 实验两模型使用相同采样、关闭思考、JSON、Bearer；保留 usage', async () => {
  for (const model of ['deepseek-flash','deepseek-v4-pro']) {
    const round = {}, messages = [{ role: 'user', content: 'fixture' }]
    const usage = { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 }
    const result = await requestCompletion({ model, key: 'fixture', sampling: { temperature: 1, top_p: 0.95 }, messages, round,
      fetcher: async (url, options) => {
        assert.equal(url, 'https://api.deepseek.com/chat/completions')
        assert.equal(options.headers.Authorization, 'Bearer fixture')
        assert.equal(options.redirect, 'error')
        assert.deepEqual(JSON.parse(options.body), { model, messages, stream: false, temperature: 1, top_p: 0.95,
          response_format: { type: 'json_object' }, thinking: { type: 'disabled' } })
        return Response.json({ model, usage, choices: [{ finish_reason: 'stop', message: { content: '{}' } }] })
      } })
    assert.equal(result, '{}'); assert.deepEqual(round.usage, usage); assert.equal(round.responseModel, model)
  }
})
test('实验网络失败只调用一次；拒绝范围以外模型', async () => {
  let count = 0
  const fetcher = async () => { count++; throw Error('offline') }
  await assert.rejects(requestCompletion({ model: 'deepseek-flash', round: {}, fetcher }), /offline/)
  assert.equal(count, 1)
  await assert.rejects(requestCompletion({ model: 'mimo-v2.6-pro', round: {}, fetcher }), /scope/)
  assert.equal(count, 1)
})
test('实验按北京时间请求起点选择平峰价格', () => {
  assert.equal(tariff('2026-11-19T00:59:00Z'), 'off')
  assert.equal(tariff('2026-11-19T01:00:00Z'), 'peak')
  assert.equal(tariff('2026-11-19T04:00:00Z'), 'off')
  assert.equal(tariff('2026-11-19T06:00:00Z'), 'peak')
  assert.equal(tariff('2026-11-19T10:00:00Z'), 'off')
  assert.equal(tariff('2026-11-21T02:00:00Z'), 'off')
})
