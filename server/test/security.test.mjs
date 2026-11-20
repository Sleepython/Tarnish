import test from 'node:test'
import assert from 'node:assert/strict'
import { once, EventEmitter } from 'node:events'
import { randomUUID, createHash } from 'node:crypto'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import express from 'express'
import { createRoutes } from '../src/routes.ts'
import { apiGuard, securityHeaders } from '../src/security.ts'
import { FileStore } from '../src/stores/file.ts'
import { readVaultSeeds } from '../src/demo.ts'
import { VOTE_NOTE_MAX_COUNT, VoteNoteLimitError } from '../src/stores/types.ts'

test('生产/演示/现场均封闭独立检索；投票始终去重且限制说明，不触发外部接口', async t => {
  const env = { ...process.env }
  const dir = await mkdtemp(join(tmpdir(), 'silver-security-'))
  const store = new FileStore(pathToFileURL(dir + sep))
  const bar = (await readVaultSeeds())[0]
  const app = express().use(securityHeaders).use('/api', createRoutes(store, [bar]))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const httpFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', () => { throw Error('禁止外部业务调用') })
  const call = async (path, body, device) => httpFetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(device ? { 'X-Silver-Device': device } : {}) },
    body: JSON.stringify(body),
  })
  try {
    for (const mode of ['NODE_ENV', 'DEMO_MODE', 'LIVE_MODE']) {
      delete process.env.NODE_ENV; delete process.env.DEMO_MODE; delete process.env.LIVE_MODE
      process.env[mode] = mode === 'NODE_ENV' ? 'production' : 'true'
      const result = await call('/search', { word: '测试' })
      assert.equal(result.status, 403)
      assert.equal(result.headers.get('x-powered-by'), null)
      assert.equal(result.headers.get('x-content-type-options'), 'nosniff')
      if (mode === 'NODE_ENV') assert.match(result.headers.get('content-security-policy'), /frame-ancestors 'none'/)
    }
    process.env.LIVE_MODE = 'false'
    const route = `/bars/${bar.id}/vote`
    const device = randomUUID()
    assert.equal((await call(route, { type: 'endorse' })).status, 400)
    assert.equal((await call(route, { type: 'endorse' }, device)).status, 200)
    assert.equal((await call(route, { type: 'endorse' }, device)).status, 409)
    assert.equal((await call(route, { type: 'challenge', note: '字'.repeat(501) }, randomUUID())).status, 400)
    assert.equal((await store.getBar(bar.id)).endorse, bar.endorse + 1)
    const stored = JSON.parse(await readFile(join(dir, 'bars', bar.id + '.json'), 'utf8'))
    assert.deepEqual(stored._voters, [createHash('sha256').update(device).digest('hex')])
    assert.equal(globalThis.fetch.mock.callCount(), 0)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    await rm(dir, { recursive: true, force: true })
    process.env = env
  }
})

test('IP 限制不随设备编号/XFF 变化，窗口恢复、并发释放和健康检查可用', () => {
  let time = 100_000
  const guard = apiGuard(() => time)
  function request({ path = '/forge', ip = '127.0.0.1', finish = true, method = 'POST' } = {}) {
    const res = new EventEmitter()
    res.set = () => res
    res.status = code => { res.code = code; return res }
    res.json = () => res
    guard({ path, method, ip, socket: {}, headers: { 'x-forwarded-for': randomUUID(), 'x-silver-device': randomUUID() } }, res, () => { res.code = 200 })
    if (finish) { res.emit('finish'); res.emit('close') }
    return res
  }
  for (let i = 0; i < 60; i++) assert.equal(request().code, 200)
  assert.equal(request().code, 429)
  assert.equal(request({ path: '/health', method: 'GET' }).code, 200)
  time += 60_000
  const pending = Array.from({ length: 12 }, () => request({ finish: false }))
  assert.ok(pending.every(res => res.code === 200))
  assert.equal(request().code, 429)
  pending[0].emit('close')
  assert.equal(request().code, 200)
  pending.forEach(res => { res.emit('finish'); res.emit('close') })
  time += 60_000
  for (let i = 0; i < 30; i++) assert.equal(request({ path: '/bars/id/vote' }).code, 200)
  assert.equal(request({ path: '/bars/id/vote' }).code, 429)
})

test('直接 Store 写入也受说明长度和总条数约束，失败不改变票数', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'silver-note-limit-'))
  const store = new FileStore(pathToFileURL(dir + sep))
  const bar = { ...(await readVaultSeeds())[0], notes: Array(VOTE_NOTE_MAX_COUNT).fill('已有说明') }
  try {
    await store.save(bar)
    await assert.rejects(store.vote(bar.id, { type: 'challenge', note: '新说明' }, 'one'), VoteNoteLimitError)
    assert.equal((await store.getBar(bar.id)).challenge, bar.challenge)
    const voted = await store.vote(bar.id, { type: 'challenge' }, 'one')
    assert.equal(voted.challenge, bar.challenge + 1)
    assert.deepEqual(voted.notes, bar.notes)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('CloudBase 仍可加载，Axios 使用修复后的 0.x 分支（离线）', () => {
  const require = createRequire(import.meta.url)
  const sdkRequire = createRequire(require.resolve('@cloudbase/node-sdk'))
  assert.equal(sdkRequire('axios/package.json').version, '0.35.0')
  const cloudbase = require('@cloudbase/node-sdk')
  assert.equal(typeof cloudbase.init, 'function')
})
