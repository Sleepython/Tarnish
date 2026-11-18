import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { digest, reserveDevice } from './live-mode.js'
import { reserveAsk } from './daily-limit.js'
import { demoMode } from './demo.js'
import { ZhihuClient, ZhihuError } from './zhihu/client.js'
import type { SilverBar, Store } from './stores/types.js'

export const askInput = z.object({ barId: z.uuid(), question: z.string().trim().min(1).max(200).transform(q => q.replace(/\s+/g, ' ')) })
export class AskError extends Error {}
export type AskEvent = { event: 'meta'; data: { fromCache: boolean } } | { event: 'delta'; data: { text: string } }
type Emit = (event: AskEvent) => void
type Flight = { text: string; fromCache?: boolean; listeners: Set<Emit>; promise: Promise<void> }
type CachedAnswer = { text: string; question: string; barId: string; createdAt: string; provider: 'zhida-fast-1p5' }
export const askCacheKey = (barId: string, question: string) => digest(JSON.stringify(['ask-v1', barId, question]))

export function askPrompt(bar: SilverBar, question: string) {
  const lang = { zh: '中文', en: '英语', yue: '粤语', ja: '日语', it: '意大利语', other: '其他语言' }
  const instruction = bar.front === '捱' && question === '和相近的词有什么不同？'
    ? '只依据可靠的通行释义，不要编造字源'
    : bar.front === '居場所' && question === '能给一个使用例句吗？'
      ? '请给出完整的日语原句和中文翻译' : ''
  return `「${bar.front}」（${lang[bar.frontLang]}）常被译成「${bar.back}」（${lang[bar.backLang]}）。${question}${instruction}`
}

export class AskService {
  private pending = new Map<string, Flight>()
  constructor(private store: Store, private client = new ZhihuClient(process.env.ZHIHU_ACCESS_SECRET || '', store.forgeCache)) {}
  async stream(bar: SilverBar, question: string, device: string | undefined, emit: Emit) {
    const key = askCacheKey(bar.id, question)
    let flight = this.pending.get(key)
    if (!flight) {
      flight = { text: '', listeners: new Set(), promise: Promise.resolve() }
      this.pending.set(key, flight)
      const active = flight
      active.promise = Promise.resolve().then(() => this.run(bar, question, device, key, active)).finally(() => this.pending.delete(key))
    }
    if (flight.fromCache !== undefined) emit({ event: 'meta', data: { fromCache: flight.fromCache } })
    if (flight.text) emit({ event: 'delta', data: { text: flight.text } })
    flight.listeners.add(emit)
    try { await flight.promise } finally { flight.listeners.delete(emit) }
  }
  private async run(bar: SilverBar, question: string, device: string | undefined, key: string, flight: Flight) {
    const broadcast = (event: AskEvent) => { for (const listener of flight.listeners) listener(event) }
    const text = (chunk: string) => { flight.text += chunk; broadcast({ event: 'delta', data: { text: chunk } }) }
    const cache = this.store.forgeCache
    const saved = (await cache.get(key))?.data as CachedAnswer | undefined
    if (saved?.text && saved.barId === bar.id && saved.question === question) {
      flight.fromCache = true
      broadcast({ event: 'meta', data: { fromCache: true } })
      const chars = Array.from(saved.text)
      for (let i = 0; i < chars.length; i += 12) { text(chars.slice(i, i + 12).join('')); await delay(15) }
      return
    }
    if (demoMode()) throw new AskError('演示模式下这个问题还没有缓存回答，请换一个已准备的问题。')
    // 失败短暂缓存在独立键下，不把中断的半篇回答当成成功缓存。
    if (await cache.get(digest('ask-failed:' + key))) throw new AskError('这个问题刚才未能完成，请一分钟后再试。')
    await reserveDevice(cache, device, Date.now(), 'ask')
    await reserveAsk(cache)
    flight.fromCache = false
    broadcast({ event: 'meta', data: { fromCache: false } })
    const content = askPrompt(bar, question)
    try {
      for await (const chunk of this.client.streamChat([{ role: 'user', content }])) {
        if (flight.text.length + chunk.length > 24_000) throw new AskError('回答过长，已停止接收，未保存为完整回答。')
        text(chunk)
      }
      const answer: CachedAnswer = { text: flight.text, question, barId: bar.id, provider: 'zhida-fast-1p5', createdAt: new Date().toISOString() }
      // 同条同问题长期复用；修改银条版本会得到新 ID，自然隔离旧回答。
      await cache.put(key, { data: answer, expiresAt: Date.now() + 365 * 86_400_000 })
    } catch (error) {
      await cache.put(digest('ask-failed:' + key), { data: true, expiresAt: Date.now() + 60_000 }).catch(() => {})
      if (error instanceof ZhihuError || error instanceof AskError) throw error
      throw new AskError(error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)
        ? '知乎直答响应超时，回答未完成。' : '暂时无法完成追问，请稍后再试。')
    }
  }
}
