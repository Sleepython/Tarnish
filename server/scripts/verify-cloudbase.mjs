import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import cloudbase from '@cloudbase/node-sdk'
import { CloudBaseStore } from '../src/stores/cloudbase.ts'
import { DuplicateVoteError } from '../src/stores/types.ts'
import { readVaultSeeds } from '../src/demo.ts'
import { digest } from '../src/live-mode.ts'

dotenv.config()
const db = cloudbase.init({ env: process.env.TCB_ENV_ID, accessKey: process.env.CLOUDBASE_APIKEY }).database({ throwOnCode: true })
const id = randomUUID(), a = digest(randomUUID()), b = digest(randomUUID())
const cacheKey = digest('verification:' + id)
try {
  const store = new CloudBaseStore(db)
  const bar = { ...(await readVaultSeeds())[0], id, front: '云端验收临时条', endorse: 0, challenge: 0, notes: [] }
  await store.save(bar)
  await store.forgeCache.put(cacheKey, { data: { ok: true }, expiresAt: Date.now() + 60_000 })
  assert.deepEqual((await store.forgeCache.get(cacheKey)).data, { ok: true })
  const results = await Promise.allSettled([1, 2, 3].map(() => store.vote(id, { type: 'endorse' }, a)))
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.ok(results.filter(r => r.status === 'rejected').every(r => r.reason instanceof DuplicateVoteError))
  await store.vote(id, { type: 'challenge', note: '另一设备的验收' }, b)
  const restarted = new CloudBaseStore()
  const saved = await restarted.getBar(id)
  assert.equal(saved.endorse, 1)
  assert.equal(saved.challenge, 1)
  assert.deepEqual(saved.notes, ['另一设备的验收'])
  assert.ok(!('_id' in saved) && !('_voters' in saved))
  assert.equal((await restarted.save(bar)).endorse, 1)
  await assert.rejects(restarted.vote(id, { type: 'challenge' }, a), DuplicateVoteError)
  assert.equal((await restarted.findLatest({ word: bar.front, sourceLang: bar.frontLang, targetLang: bar.backLang })).id, id)
  console.log(JSON.stringify({ passed: true, cache: true, concurrentDuplicateRejected: true, twoDevicesShared: true, newConnectionPersistent: true }))
} catch (error) {
  console.error('云端验收失败：', error.code || error.name, error.message?.slice(0, 200))
  process.exitCode = 1
} finally {
  // 只删除本次随机 ID 的测试记录，不触碰种子或用户投票。
  for (const [collection, key] of [['bars', id], ['votes', digest(id + ':' + a)], ['votes', digest(id + ':' + b)], ['cache', digest('forge:' + cacheKey)]]) {
    try { await db.collection(collection).doc(key).remove() } catch { console.error('临时记录清理未完成：', collection, key); process.exitCode = 1 }
  }
}
process.exit(process.exitCode ?? 0)
