// 一次性新问题验收；后续重跑只能复用缓存，不覆盖首次实测记录。
import { access, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import dotenv from 'dotenv'
import { CloudBaseStore } from '../src/stores/cloudbase.ts'
import { AskService, askCacheKey } from '../src/ask-service.ts'
import { ZhihuClient } from '../src/zhihu/client.ts'
import { readVaultSeeds } from '../src/demo.ts'

dotenv.config()
const marker = new URL('../../.env.ask-word-only-once', import.meta.url)
const question = '请用日常对话说明缘分和命运有什么区别。'
let report
try {
  const store = new CloudBaseStore()
  const bar = (await readVaultSeeds()).find(row => row.front === '缘分')
  const cached = await store.forgeCache.get(askCacheKey(bar.id, question))
  if (!cached) {
    try { await access(marker); throw Error('本轮已经发起过真实验收，禁止重复消耗额度') }
    catch (error) { if (error.code !== 'ENOENT') throw error }
    await writeFile(marker, JSON.stringify({ barId: bar.id, question, at: new Date().toISOString() }), { flag: 'wx' })
  }
  report = { question, word: bar.front, cachedBefore: !!cached, calls: 0, requestBody: null,
    fromCache: null, firstDeltaMs: null, elapsedMs: 0, chunks: 0, complete: false, text: '' }
  const start = performance.now()
  const client = new ZhihuClient(process.env.ZHIHU_ACCESS_SECRET, store.forgeCache, (url, options) => {
    if (++report.calls > 1) throw Error('禁止第二次模型调用')
    report.requestBody = JSON.parse(options.body)
    if (/银条|刻/.test(report.requestBody.messages[0].content)) throw Error('提问含产品实物措辞')
    return fetch(url, options)
  })
  await new AskService(store, client).stream(bar, question, undefined, event => {
    if (event.event === 'meta') report.fromCache = event.data.fromCache
    else {
      report.firstDeltaMs ??= Math.round(performance.now() - start)
      report.chunks++; report.text += event.data.text
    }
  })
  report.elapsedMs = Math.round(performance.now() - start)
  report.complete = true
  if ((await store.forgeCache.get(askCacheKey(bar.id, question)))?.data.text !== report.text) throw Error('缓存回读不一致')
  const target = cached ? 'ask-word-only-replay.json' : 'ask-word-only.json'
  await writeFile(new URL('../../verification/' + target, import.meta.url), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify({ ...report, text: undefined, chars: Array.from(report.text).length, productWordsInAnswer: /银条|刻字|信物|纪念品/.test(report.text) }))
} catch (error) {
  console.error('单次验收失败：', error.message?.slice(0, 180))
  if (report) await writeFile(new URL('../../verification/ask-word-only-error.json', import.meta.url), JSON.stringify(report, null, 2))
  process.exitCode = 1
}
process.exit(process.exitCode ?? 0)
