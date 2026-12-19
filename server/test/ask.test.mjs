import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { once } from 'node:events'
import express from 'express'
import { AskService, askCacheKey, askInput, askPrompt } from '../src/ask-service.ts'
import { ZhihuClient } from '../src/zhihu/client.ts'
import { BrowserStore } from '../src/stores/browser.ts'
import { FileStore } from '../src/stores/file.ts'
import { readVaultSeeds } from '../src/demo.ts'
import { reserveAsk, reserveForge, AskDailyLimitError } from '../src/daily-limit.ts'
import { reserveDevice, DeviceLimitError } from '../src/live-mode.ts'
import { createRoutes } from '../src/routes.ts'
import { askStream } from '../../client/src/lib/ask-stream.ts'

const frame = obj => 'data: ' + JSON.stringify(obj) + '\r\n\r\n'
const delta = text => frame({ choices: [{ delta: { content: text }, finish_reason: null }] })
const ending = frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + 'data: [DONE]\r\n\r\n'
test('定向追问约束只附加到指定词与问题，缓存仍使用原预设问题', async () => {
  const old = { ...process.env }
  Object.assign(process.env, { DEMO_MODE: 'false', LIVE_MODE: 'false', ASK_DAILY_LIMIT: '80' })
  try {
    for (const [word, question, instruction] of [
      ['捱', '和相近的词有什么不同？', '只依据可靠的通行释义，不要编造字源'],
      ['居場所', '能给一个使用例句吗？', '请给出完整的日语原句和中文翻译'],
    ]) {
      const bar = (await readVaultSeeds()).find(row => row.front === word)
      const store = new BrowserStore()
      let calls = 0
      const service = new AskService(store, { async *streamChat(messages) {
        calls++
        assert.ok(messages[0].content.endsWith(question + instruction))
        yield '修订后的完整回答'
      } })
      assert.ok(!askPrompt(bar, '其他问题').includes(instruction))
      await service.stream(bar, question, undefined, () => {})
      assert.equal((await store.forgeCache.get(askCacheKey(bar.id, question))).data.question, question)
      await service.stream(bar, question, undefined, event => { if (event.event === 'meta') assert.equal(event.data.fromCache, true) })
      assert.equal(calls, 1)
    }
  } finally { process.env = old }
})
function response(text, size = 2) {
  const bytes = new TextEncoder().encode(text)
  return new Response(new ReadableStream({ start(controller) {
    for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size))
    controller.close()
  } }), { headers: { 'Content-Type': 'text/event-stream' } })
}

test('直答 SSE 跨字节中文、CRLF、心跳，只透传正文，三个请求字段', async () => {
  let calls = 0
  const client = new ZhihuClient('fixture', new BrowserStore().forgeCache, async (_url, request) => {
    calls++
    const body = JSON.parse(request.body)
    assert.deepEqual(Object.keys(body).sort(), ['messages', 'model', 'stream'])
    assert.equal(body.model, 'zhida-fast-1p5'); assert.equal(body.stream, true)
    return response(': keep-alive\r\n\r\n' + frame({ choices: [{ delta: { reasoning_content: '不可透传' } }] }) + delta('缘分🐻') + ending)
  })
  let result = ''
  for await (const chunk of client.streamChat([{ role: 'user', content: '测试' }])) result += chunk
  assert.equal(result, '缘分🐻'); assert.equal(calls, 1)
})

test('中途错误、30001、异常结束、断流和空正文均失败且不重试', async () => {
  for (const input of [delta('半篇') + frame({ error: { code: 30001 } }) + ending,
    delta('半篇') + frame({ choices: [{ delta: {}, finish_reason: 'error' }] }),
    delta('半篇'), ending, delta('半篇') + 'data: {bad json}\n\n', delta('半篇') + frame({ choices: [{ finish_reason: 'length' }] })]) {
    let calls = 0
    const client = new ZhihuClient('fixture', new BrowserStore().forgeCache, async () => { calls++; return response(input) })
    await assert.rejects(async () => { for await (const _ of client.streamChat([{ role: 'user', content: '测试' }])) {} })
    assert.equal(calls, 1)
  }
  for (const status of [429, 500]) {
    let calls = 0
    const client = new ZhihuClient('fixture', new BrowserStore().forgeCache, async () => {
      calls++; return Response.json({ error: { code: status === 429 ? 30001 : 'internal_error' } }, { status })
    })
    await assert.rejects(async () => { for await (const _ of client.streamChat([{ role: 'user', content: '测试' }])) {} })
    assert.equal(calls, 1)
  }
})

test('同条同问题并发只调用一次，文件缓存跨 Store 重建回放且不占新额度', async () => {
  const old = { ...process.env }, dir = await mkdtemp(join(tmpdir(), 'silver-ask-'))
  const root = pathToFileURL(dir + sep)
  Object.assign(process.env, { DEMO_MODE: 'false', LIVE_MODE: 'false', ASK_DAILY_LIMIT: '80' })
  const bar = (await readVaultSeeds())[0]
  let calls = 0
  const client = { async *streamChat(messages) {
    calls++
    assert.deepEqual(messages, [{ role: 'user', content: `「${bar.front}」（中文）常被译成「${bar.back}」（英语）。这个词在什么场合用？` }])
    assert.doesNotMatch(messages[0].content, /银条|刻/)
    await delay(10); yield '这是回答。'; yield '没有思维过程。'
  } }
  try {
    const store = new FileStore(root), service = new AskService(store, client)
    const a = [], b = []
    await Promise.all([service.stream(bar, '这个词在什么场合用？', undefined, e => a.push(e)), service.stream(bar, '这个词在什么场合用？', undefined, e => b.push(e))])
    assert.equal(calls, 1)
    assert.equal(a.filter(e => e.event === 'delta').map(e => e.data.text).join(''), b.filter(e => e.event === 'delta').map(e => e.data.text).join(''))
    process.env.ASK_DAILY_LIMIT = '0'
    const replay = []
    await new AskService(new FileStore(root), client).stream(bar, '这个词在什么场合用？', undefined, e => replay.push(e))
    assert.equal(calls, 1); assert.equal(replay[0].data.fromCache, true)
    assert.equal(replay.filter(e => e.event === 'delta').map(e => e.data.text).join(''), '这是回答。没有思维过程。')
    assert.equal(askInput.parse({ barId: bar.id, question: '  一个\n 问题 ' }).question, '一个 问题')
    process.env.DEMO_MODE = 'true'
    await assert.rejects(new AskService(new FileStore(root), client).stream(bar, '未缓存问题', undefined, () => {}), /演示模式/)
    assert.equal(calls, 1)
  } finally { process.env = old; await rm(dir, { recursive: true, force: true }) }
})

test('中途失败不缓存半篇，重复请求短时拒绝且不再次调用', async () => {
  const old = { ...process.env }
  Object.assign(process.env, { DEMO_MODE: 'false', LIVE_MODE: 'false', ASK_DAILY_LIMIT: '80' })
  try {
    const store = new BrowserStore(), bar = (await readVaultSeeds())[0]
    let calls = 0
    const service = new AskService(store, { async *streamChat() { calls++; yield '半篇'; throw Error('网络断开') } })
    await assert.rejects(service.stream(bar, '问题', undefined, () => {}))
    assert.equal(await store.forgeCache.get(askCacheKey(bar.id, '问题')), undefined)
    await assert.rejects(service.stream(bar, '问题', undefined, () => {}), /一分钟/)
    assert.equal(calls, 1)
  } finally { process.env = old }
})

test('追问每天默认 80，单设备滑动一分钟 3 次，与刻银计数隔离', async () => {
  const old = { ...process.env }
  delete process.env.ASK_DAILY_LIMIT
  Object.assign(process.env, { LIVE_MODE: 'true', FORGE_DAILY_LIMIT: '1' })
  try {
    const cache = new BrowserStore().forgeCache
    const attempts = await Promise.allSettled(Array.from({ length: 81 }, () => reserveAsk(cache)))
    assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 80)
    assert.ok(attempts[80].reason instanceof AskDailyLimitError)
    await reserveForge(cache)
    const now = Date.now()
    const devices = await Promise.allSettled(Array.from({ length: 4 }, () => reserveDevice(cache, 'a', now, 'ask')))
    assert.equal(devices.filter(r => r.status === 'fulfilled').length, 3)
    assert.ok(devices[3].reason instanceof DeviceLimitError)
    await reserveDevice(cache, 'a', now, 'forge')
    await reserveDevice(cache, 'b', now, 'ask')
    await reserveDevice(cache, 'a', now + 60_000, 'ask')
  } finally { process.env = old }
})

test('POST /api/ask 真实本地 HTTP SSE，前端解析缓存及中途错误，缺少银条时不调用', async t => {
  const old = { ...process.env }, realFetch = globalThis.fetch
  Object.assign(process.env, { ZHIHU_ASK_ENABLED: 'true', DEMO_MODE: 'false', LIVE_MODE: 'false', ASK_DAILY_LIMIT: '80', ZHIHU_ACCESS_SECRET: 'fixture' })
  const bar = (await readVaultSeeds())[0]
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => { calls++; return response(delta('你好，缘分。') + ending) })
  const app = express()
  app.use('/api', createRoutes(new BrowserStore(), [bar]))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  try {
    const invoke = body => realFetch(base + '/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    assert.equal((await invoke({ barId: bar.id, question: '' })).status, 400)
    assert.equal((await invoke({ barId: '00000000-0000-4000-8000-000000000000', question: '问题' })).status, 404)
    assert.equal(calls, 0)
    const first = await invoke({ barId: bar.id, question: '测试问题' })
    const text = await first.text()
    assert.match(first.headers.get('content-type'), /text\/event-stream/)
    assert.match(text, /event: done/); assert.match(text, /你好，缘分/)
    const cache = await invoke({ barId: bar.id, question: '测试问题' })
    assert.match(await cache.text(), /"fromCache":true/); assert.equal(calls, 1)
    const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => '00000000-0000-4000-8000-000000000000', setItem() {} } })
    let output = '', cached = false
    try {
      const mock = t.mock.method(globalThis, 'fetch', () => realFetch(base + '/api/ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ barId: bar.id, question: '测试问题' }) }))
      await askStream(bar.id, '测试问题', new AbortController().signal, text => output += text, hit => cached = hit)
      assert.equal(output, '你好，缘分。'); assert.equal(cached, true); mock.mock.restore()
      const fail = t.mock.method(globalThis, 'fetch', () => Promise.resolve(response('event: delta\ndata: {"text":"半篇"}\n\nevent: error\ndata: {"error":"回答中断"}\n\n')))
      await assert.rejects(askStream(bar.id, '问题', new AbortController().signal, () => {}, () => {}), /回答中断/)
      fail.mock.restore()
    } finally { if (storage) Object.defineProperty(globalThis, 'localStorage', storage); else delete globalThis.localStorage }
  } finally { await new Promise(resolve => server.close(resolve)); process.env = old }
})
