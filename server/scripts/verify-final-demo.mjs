// 发布后仅验证已知演示条与已预热的问题；云缓存预检失败就停止，禁止生成新回答。
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import { CloudBaseStore } from '../src/stores/cloudbase.ts'
import { askCacheKey } from '../src/ask-service.ts'
import { sseFrames } from '../src/sse.ts'

dotenv.config({ quiet: true })
const origin = 'https://silver-349758-11-1533880294.sh.run.tcloudbase.com'
const root = new URL('../../', import.meta.url)
const device = randomUUID()
const report = { checkedAt: new Date().toISOString(), origin, forges: [], asks: [], historical: [] }
async function request(path, body) {
  return fetch(origin + '/api' + path, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    headers: { 'Content-Type': 'application/json', 'X-Silver-Device': device }, signal: AbortSignal.timeout(25_000) })
}
try {
  const bars = JSON.parse(await readFile(new URL('server/data/demo-cache.json', root), 'utf8'))
  const warm = JSON.parse(await readFile(new URL('verification/demo-ask-warm.json', root), 'utf8'))
  // 保留最初预热记录；有明确修订时使用新回答做缓存比对。
  const repair = await readFile(new URL('verification/demo-ask-repair.json', root), 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return []; throw error })
  for (const row of repair) {
    const index = warm.findIndex(previous => previous.barId === row.barId && previous.question === row.question)
    assert.ok(index >= 0 && row.status === 'complete')
    warm[index] = row
  }
  assert.equal(warm.length, 12)
  const store = new CloudBaseStore()
  for (const row of warm) {
    const saved = await store.forgeCache.get(askCacheKey(row.barId, row.question))
    assert.equal(saved?.data.text, row.text, '云缓存未就绪，禁止发送追问')
  }
  report.health = { status: (await request('/health')).status }
  assert.equal(report.health.status, 200)
  for (const bar of bars) {
    for (const sourceLang of [bar.frontLang, ...(['ja', 'it'].includes(bar.frontLang) ? ['other'] : [])]) {
      const response = await request('/forge', { word: bar.front, sourceLang, targetLang: bar.backLang })
      assert.equal(response.status, 200)
      const result = await response.json()
      assert.equal(result.fromCache, true)
      assert.equal(result.id, bar.id)
      assert.equal(result.frontLang, bar.frontLang)
      assert.equal(result.magic, bar.magic)
      assert.doesNotMatch(result.answer, /\b(?:confidence|cite|json)\b|接口未提供作者名/i)
      assert.ok(result.citations.every(c => c.author !== '接口未提供作者名'))
      report.forges.push({ word: bar.front, requested: sourceLang, returned: result.frontLang, id: result.id, fromCache: true })
    }
  }
  for (const row of warm) {
    const response = await request('/ask', { barId: row.barId, question: row.question })
    assert.equal(response.status, 200)
    let text = '', fromCache = false, done = false
    for await (const frame of sseFrames(response.body)) {
      const data = JSON.parse(frame.data)
      if (frame.event === 'meta') { assert.equal(data.fromCache, true); fromCache = true }
      if (frame.event === 'delta') text += data.text
      if (frame.event === 'done') done = true
      assert.notEqual(frame.event, 'error')
    }
    assert.ok(fromCache && done)
    assert.equal(text, row.text)
    report.asks.push({ word: row.word, question: row.question, fromCache, done, chars: Array.from(text).length })
  }
  // 历史缘分 A 的旧链接仍可访问，不把它悄悄替换成新版本。
  const oldResponse = await request('/bars/61613d46-968a-4981-9a6f-a444a677f114')
  assert.equal(oldResponse.status, 200)
  const old = await oldResponse.json()
  assert.equal(old.front, '缘分')
  report.historical.push({ word: old.front, id: old.id, accessible: true })
  report.modelCalls = 0
  await writeFile(new URL('verification/final-demo-online.json', root), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify({ healthy: true, cachedForges: report.forges.length, cachedAnswers: report.asks.length, historicalLinks: report.historical.length, modelCalls: 0 }))
} catch (error) { console.error('线上验收失败：', error.message); process.exitCode = 1 }
process.exit(process.exitCode ?? 0)
