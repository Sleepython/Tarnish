import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { FileStore } from '../src/stores/file.ts'
import { BrowserStore } from '../src/stores/browser.ts'
import { BarService } from '../src/bar-service.ts'
import { DuplicateVoteError } from '../src/stores/types.ts'
import { reserveDevice, deviceId, DeviceError, DeviceLimitError } from '../src/live-mode.ts'
import { reserveForge, DailyLimitError } from '../src/daily-limit.ts'
import { readVaultSeeds } from '../src/demo.ts'

test('现场滑动一分钟并发最多六根；边界过期，设备独立，缓存不占次数', async t => {
  const old = { ...process.env }
  process.env.LIVE_MODE = 'true'
  const cache = new BrowserStore().forgeCache
  const now = Date.now()
  try {
    assert.throws(() => deviceId(undefined), DeviceError)
    assert.throws(() => deviceId('arbitrary'), DeviceError)
    const device = deviceId(randomUUID())
    const attempts = await Promise.allSettled(Array.from({ length: 9 }, () => reserveDevice(cache, device, now)))
    assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 6)
    assert.ok(attempts.filter(r => r.status === 'rejected').every(r => r.reason instanceof DeviceLimitError))
    await reserveDevice(cache, deviceId(randomUUID()), now)
    await assert.rejects(reserveDevice(cache, device, now + 59_999), DeviceLimitError)
    await reserveDevice(cache, device, now + 60_000)
    const store = new BrowserStore()
    t.mock.method(globalThis, 'fetch', () => { throw Error('网络不应触发') })
    const put = t.mock.method(store.forgeCache, 'put')
    const service = new BarService(store)
    for (let i = 0; i < 9; i++) assert.equal((await service.forge({ word: '缘分', sourceLang: 'zh', targetLang: 'en' }, device)).fromCache, true)
    assert.equal(put.mock.callCount(), 0)
  } finally { process.env = old }
})

test('默认每日 300 根，并发预留第 301 次被拒绝', async () => {
  const previous = process.env.FORGE_DAILY_LIMIT
  delete process.env.FORGE_DAILY_LIMIT
  try {
    const results = await Promise.allSettled(Array.from({ length: 301 }, () => reserveForge(newStore.forgeCache)))
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 300)
    assert.ok(results[300].reason instanceof DailyLimitError)
  } finally {
    if (previous === undefined) delete process.env.FORGE_DAILY_LIMIT
    else process.env.FORGE_DAILY_LIMIT = previous
  }
})
const newStore = new BrowserStore()

test('文件模式每设备每银条一票，重建 Store 保留票数和去重，隐藏设备标识', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'silver-live-'))
  const root = pathToFileURL(dir + sep)
  const bar = (await readVaultSeeds())[0]
  try {
    let store = new FileStore(root)
    await store.save(bar)
    const attempts = await Promise.allSettled([1, 2, 3].map(() => store.vote(bar.id, { type: 'endorse' }, 'device-a')))
    assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1)
    store = new FileStore(root)
    await assert.rejects(store.vote(bar.id, { type: 'challenge' }, 'device-a'), DuplicateVoteError)
    const voted = await store.vote(bar.id, { type: 'challenge', note: '另一设备' }, 'device-b')
    assert.equal(voted.endorse, bar.endorse + 1)
    assert.equal(voted.challenge, bar.challenge + 1)
    assert.ok(!('_voters' in voted))
    assert.ok(!('_voters' in (await store.list())[0]))
    assert.equal((await store.save(bar)).endorse, bar.endorse + 1)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
