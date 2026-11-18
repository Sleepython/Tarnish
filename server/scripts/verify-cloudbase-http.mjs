import assert from 'node:assert/strict'
import { readFile, writeFile, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import cloudbase from '@cloudbase/node-sdk'
import { CloudBaseStore } from '../src/stores/cloudbase.ts'
import { readVaultSeeds } from '../src/demo.ts'
import { digest } from '../src/live-mode.ts'

dotenv.config()
const base = process.env.VERIFY_ORIGIN || 'https://silver-349758-11-1533880294.sh.run.tcloudbase.com'
const snapshot = new URL('../../.env.cloudbase-http-check', import.meta.url)
const db = cloudbase.init({ env: process.env.TCB_ENV_ID, accessKey: process.env.CLOUDBASE_APIKEY }).database({ throwOnCode: true })
async function request(path, device, body) {
  const response = await fetch(base + '/api' + path, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    headers: { 'Content-Type': 'application/json', ...(device ? { 'X-Silver-Device': device } : {}) }, signal: AbortSignal.timeout(20000) })
  return { status: response.status, data: await response.json() }
}
try {
  if (process.argv.includes('--prepare')) {
    const state = { id: randomUUID(), devices: [randomUUID(), randomUUID(), randomUUID()] }
    await writeFile(snapshot, JSON.stringify(state))
    const bar = { ...(await readVaultSeeds())[0], id: state.id, front: '部署验收临时条', endorse: 0, challenge: 0, notes: [] }
    await new CloudBaseStore(db).save(bar)
    const vote = '/bars/' + state.id + '/vote'
    assert.equal((await request('/health')).status, 200)
    assert.equal((await request(vote, state.devices[0], { type: 'endorse' })).data.endorse, 1)
    assert.equal((await request(vote, state.devices[1], { type: 'challenge', note: 'HTTP 设备 B' })).data.challenge, 1)
    assert.equal((await request(vote, state.devices[0], { type: 'challenge' })).status, 409)
    assert.equal((await request('/bars/' + state.id, state.devices[1])).data.endorse, 1)
    const forged = await request('/forge', state.devices[0], { word: '缘分', sourceLang: 'zh', targetLang: 'en' })
    assert.equal(forged.data.fromCache, true)
    assert.equal((await request('/forge', undefined, { word: '缘分', sourceLang: 'zh', targetLang: 'en' })).status, 400)
    assert.equal((await request('/search', state.devices[0], { word: '缘分' })).status, 403)
    console.log('公网 HTTP：两种设备身份投票互见、重复票 409、演示缓存与设备校验通过；待服务替换后复核。')
  } else {
    const state = JSON.parse(await readFile(snapshot, 'utf8'))
    try {
      const saved = await request('/bars/' + state.id)
      assert.equal(saved.data.endorse, 1)
      assert.equal(saved.data.challenge, 1)
      assert.deepEqual(saved.data.notes, ['HTTP 设备 B'])
      const vote = '/bars/' + state.id + '/vote'
      assert.equal((await request(vote, state.devices[0], { type: 'endorse' })).status, 409)
      const parallel = await Promise.all([1, 2, 3].map(() => request(vote, state.devices[2], { type: 'endorse' })))
      assert.deepEqual(parallel.map(r => r.status).sort(), [200, 409, 409])
      assert.equal((await request('/bars/' + state.id)).data.endorse, 2)
      console.log('公网 HTTP：服务替换后数据和一票限制保留；并发三票只接受一次。模型与搜索调用均为 0。')
    } finally {
      await db.collection('bars').doc(state.id).remove()
      for (const device of state.devices) await db.collection('votes').doc(digest(state.id + ':' + digest(device))).remove()
      await unlink(snapshot)
    }
  }
} catch (error) {
  console.error('HTTP 验收失败：', error.code || error.name, error.message?.slice(0, 200))
  process.exitCode = 1
}
process.exit(process.exitCode ?? 0)
