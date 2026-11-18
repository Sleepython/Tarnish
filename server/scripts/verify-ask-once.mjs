// 固定验收问题；已发起一次后，即使失败也不自动再次消耗直答额度。
import { access, mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import dotenv from 'dotenv'
import { sseFrames } from '../src/sse.ts'
import { CloudBaseStore } from '../src/stores/cloudbase.ts'
import { askCacheKey } from '../src/ask-service.ts'
import { readVaultSeeds } from '../src/demo.ts'

dotenv.config()
const base = process.env.VERIFY_ORIGIN || 'https://silver-349758-11-1533880294.sh.run.tcloudbase.com'
const question = '这个词在什么场合用？'
const bar = (await readVaultSeeds()).find(row => row.front === '缘分')
const marker = new URL('../../.env.ask-once', import.meta.url)
try {
  const store = new CloudBaseStore()
  const cached = await store.forgeCache.get(askCacheKey(bar.id, question))
  const file = new URL('../../verification/' + (cached ? 'ask-replay.json' : 'ask-real.json'), import.meta.url)
  if (!cached) {
    try { await access(marker); throw Error('唯一一次验收已经发起过，未命中缓存；禁止再次真实调用') }
    catch (error) { if (error.code !== 'ENOENT') throw error }
    await writeFile(marker, JSON.stringify({ barId: bar.id, question, startedAt: new Date().toISOString() }), { flag: 'wx' })
  }
  const started = performance.now()
  const response = await fetch(base + '/api/ask', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Silver-Device': randomUUID() },
    body: JSON.stringify({ barId: bar.id, question }), signal: AbortSignal.timeout(105_000) })
  if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) throw Error('HTTP ' + response.status)
  const report = { barId: bar.id, word: bar.front, question, fromCache: null, chunks: 0, firstDeltaMs: null, elapsedMs: 0, complete: false, text: '', error: '' }
  try {
    for await (const { event, data } of sseFrames(response.body)) {
      const item = JSON.parse(data)
      if (event === 'meta') report.fromCache = item.fromCache
      if (event === 'delta') {
        report.firstDeltaMs ??= Math.round(performance.now() - started)
        report.chunks++; report.text += item.text
      }
      if (event === 'error') report.error = item.error
      if (event === 'done') report.complete = true
    }
  } finally {
    report.elapsedMs = Math.round(performance.now() - started)
    await mkdir(new URL('../../verification/', import.meta.url), { recursive: true })
    await writeFile(file, JSON.stringify(report, null, 2) + '\n')
    console.log(JSON.stringify({ ...report, text: undefined, chars: Array.from(report.text).length }))
  }
  if (!report.complete || report.error) throw Error(report.error || '回答未完成')
  const saved = await store.forgeCache.get(askCacheKey(bar.id, question))
  if (saved?.data.text !== report.text) throw Error('云端缓存与流式正文不一致')
  console.log('完整正文已写入云端缓存，回读与 SSE 一致。')
} catch (error) { console.error(error.message?.slice(0, 200)); process.exitCode = 1 }
process.exit(process.exitCode ?? 0)
