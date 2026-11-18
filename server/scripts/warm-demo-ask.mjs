// 用户明确授权四根最终版各三个预设问题重新生成一次。成功覆盖同键缓存；失败保留旧缓存，不重试。
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import dotenv from 'dotenv'
import { readVaultSeeds } from '../src/demo.ts'
import { AskService, askCacheKey } from '../src/ask-service.ts'
import { CloudBaseStore } from '../src/stores/cloudbase.ts'
import { ZhihuClient } from '../src/zhihu/client.ts'

dotenv.config({ quiet: true })
const root = new URL('../../', import.meta.url)
const repair = process.argv.includes('--repair')
const directory = new URL(repair ? 'server/data/forge-cache/demo-ask-repair-20261118/' : 'server/data/forge-cache/demo-ask-20261118/', root)
const reportPath = new URL(repair ? 'verification/demo-ask-repair.json' : 'verification/demo-ask-warm.json', root)
const words = repair ? ['捱', '居場所'] : ['缘分', 'traduttore', '捱', '居場所']
const presets = ['这个词在什么场合用？', '和相近的词有什么不同？', '能给一个使用例句吗？']
const reports = []
let calls = 0, lastCall = 0
try {
  await mkdir(directory, { recursive: true })
  const bars = await readVaultSeeds()
  const store = new CloudBaseStore()
  for (const word of words) {
    const bar = bars.find(row => row.front === word)
    for (const question of presets) {
      if (repair && question !== (word === '捱' ? presets[1] : presets[2])) continue
      const key = askCacheKey(bar.id, question)
      const path = new URL(key + '.json', directory)
      let record
      try { record = JSON.parse(await readFile(path, 'utf8')) }
      catch (error) { if (error.code !== 'ENOENT') throw error }
      if (record) {
        if (record.status !== 'complete') throw Error('已有未完成/失败尝试，停止，禁止自动重复调用：' + word + question)
        reports.push(record)
        continue
      }
      if (lastCall) await delay(Math.max(0, 65_000 - (Date.now() - lastCall)))
      const previous = await store.forgeCache.get(key)
      record = { word, barId: bar.id, source: bar.frontLang, back: bar.back, question,
        status: 'pending', calls: 0, startedAt: new Date().toISOString(), text: '' }
      // 排他标记先于发起请求，意外退出也不会自动再扣一次额度。
      await writeFile(path, JSON.stringify(record), { flag: 'wx' })
      if (previous) await writeFile(new URL(key + '-previous.json', directory), JSON.stringify(previous), { flag: 'wx' })
      const cache = {
        get: async current => current === key ? undefined : store.forgeCache.get(current),
        put: (current, entry) => store.forgeCache.put(current, entry),
      }
      const serviceStore = Object.create(store)
      serviceStore.forgeCache = cache
      const client = new ZhihuClient(process.env.ZHIHU_ACCESS_SECRET, cache, (url, options) => {
        if (++record.calls !== 1 || ++calls > (repair ? 2 : 12)) throw Error('超过本次授权的调用次数')
        lastCall = Date.now()
        record.request = JSON.parse(options.body)
        if (/银条|刻/.test(record.request.messages[0].content)) throw Error('请求含产品措辞')
        return fetch(url, options)
      })
      const began = performance.now()
      try {
        await new AskService(serviceStore, client).stream(bar, question, undefined, event => {
          if (event.event === 'delta') {
            record.firstDeltaMs ??= Math.round(performance.now() - began)
            record.text += event.data.text
          }
        })
        const saved = await store.forgeCache.get(key)
        if (saved?.data.text !== record.text || saved?.data.barId !== bar.id) throw Error('云缓存回读不一致')
        record.status = 'complete'
        record.cached = true
      } catch (error) {
        record.status = 'failed'; record.error = error.message; record.limited = !!error.limited
      }
      record.elapsedMs = Math.round(performance.now() - began)
      await writeFile(path, JSON.stringify(record, null, 2))
      reports.push(record)
      await writeFile(reportPath, JSON.stringify(reports, null, 2) + '\n')
      console.log(JSON.stringify({ completed: reports.length, word, question, status: record.status,
        elapsedMs: record.elapsedMs, chars: Array.from(record.text).length, calls, error: record.error }))
      if (record.status !== 'complete') throw Error('本次请求失败，停止所有后续直答，不重试')
    }
  }
  await writeFile(reportPath, JSON.stringify(reports, null, 2) + '\n')
  console.log('预热完成，新增直答调用：' + calls)
} catch (error) { console.error(error.message); process.exitCode = 1 }
process.exit(process.exitCode ?? 0)
