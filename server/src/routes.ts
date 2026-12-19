import { Router, json, type ErrorRequestHandler } from 'express'
import { z } from 'zod'
import { BarService, GenerationError } from './bar-service.js'
import { ForgeQueueTimeout } from './forge-queue.js'
import { forgeInput } from './generation.js'
import { displayCitation } from './retrievers/types.js'
import { BrowserVoteError, DuplicateVoteError, VoteNoteLimitError, VOTE_NOTE_MAX_LENGTH } from './stores/types.js'
import type { SilverBar, Store } from './stores/types.js'
import { DailyLimitError, AskDailyLimitError } from './daily-limit.js'
import { DemoCacheMiss, findArchivedBar } from './demo.js'
import { liveMode, deviceId, DeviceError, DeviceLimitError } from './live-mode.js'
import { AskService, AskError, askInput } from './ask-service.js'
import { ZhihuError } from './zhihu/client.js'
import { apiGuard } from './security.js'
import { createOAuth, type OAuthOptions } from './auth/oauth.js'
import { zhihuRetrievalEnabled, zhihuAskEnabled } from './features.js'

const searchInput = z.object({
  word: z.string().trim().min(1).refine(s => Array.from(s).length <= 20),
  targetLang: z.enum(['zh', 'en', 'yue', 'ja', 'it', 'other']).default('en'),
})
const voteInput = z.object({ type: z.enum(['endorse', 'challenge']), note: z.string().trim().max(VOTE_NOTE_MAX_LENGTH).optional() })

export function createRoutes(store: Store, seeds: SilverBar[] = [], oauthOptions?: OAuthOptions) {
  const routes = Router()
  const service = new BarService(store)
  const ask = new AskService(store)
  const auth = createOAuth(store, oauthOptions)
  routes.use(apiGuard(), json({ limit: '8kb' }))
  routes.use(auth.router)
  routes.get('/health', (_req, res) => { res.set('Cache-Control', 'no-store').json({ ok: true }) })
  routes.get('/config', (_req, res) => { res.set('Cache-Control', 'no-store').json({ store: store.mode, loginEnabled: auth.enabled, liveMode: liveMode(), zhihuRetrievalEnabled: zhihuRetrievalEnabled(), askEnabled: zhihuAskEnabled() }) })
  routes.post('/search', async (req, res) => {
    // 现场检索只由受限额保护的刻银流程触发，避免公开入口绕过额度控制。
    if (process.env.NODE_ENV === 'production' || process.env.DEMO_MODE === 'true' || liveMode()) {
      return res.status(403).json({ error: '当前模式请通过刻银页检索' })
    }
    const input = searchInput.safeParse(req.body)
    if (!input.success) return res.status(400).json({ error: '请填写 1–20 字的词并选择目标语言' })
    try { return res.json((await service.retrieval.retriever.search(input.data.word, 'zh', input.data.targetLang)).map(displayCitation)) }
    catch { return res.status(503).json({ error: '暂时无法检索引用' }) }
  })
  routes.post('/forge', async (req, res) => {
    const input = forgeInput.safeParse(req.body)
    if (!input.success) return res.status(400).json({ error: '词须为 1–20 字，源语言与目标语言须有效且不同' })
    const device = deviceId(req.get('X-Silver-Device'))
    if (!req.get('Accept')?.includes('text/event-stream')) return res.json(await service.forge(input.data, device))
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    const send = (event: string, data: unknown) => {
      if (!res.destroyed && !res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    }
    const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': keep-alive\n\n') }, 10_000)
    res.once('close', () => clearInterval(heartbeat))
    try {
      const bar = await service.forge(input.data, device, stage => send('stage', { stage }),event=>send('progress',event))
      send('result', bar)
    } catch (error) {
      send('error', { error: error instanceof GenerationError || error instanceof DemoCacheMiss || error instanceof DailyLimitError
        || error instanceof DeviceLimitError || error instanceof ForgeQueueTimeout ? error.message : '刻银服务暂不可用，请稍后重试。' })
    } finally { clearInterval(heartbeat); res.end() }
  })
  routes.post('/ask', async (req, res) => {
    if (!zhihuAskEnabled()) return res.status(403).json({ error: '追问功能暂未开放。' })
    const input = askInput.safeParse(req.body)
    if (!input.success) return res.status(400).json({ error: '请选择银条，并输入 1–200 字的问题。' })
    const device = deviceId(req.get('X-Silver-Device'))
    const bar = await store.getBar(input.data.barId) ?? seeds.find(row => row.id === input.data.barId) ?? await findArchivedBar(input.data.barId)
    if (!bar) return res.status(404).json({ error: '银库中没有这根银条' })
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    const send = (event: string, data: unknown) => {
      if (!res.destroyed && !res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    }
    const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': keep-alive\n\n') }, 10_000)
    res.once('close', () => clearInterval(heartbeat))
    try {
      await ask.stream(bar, input.data.question, device, ({ event, data }) => send(event, data))
      send('done', { ok: true })
    } catch (error) {
      send('error', { error: error instanceof AskError || error instanceof ZhihuError || error instanceof AskDailyLimitError || error instanceof DeviceLimitError
        ? error.message : '追问服务暂不可用，请稍后再试。' })
    } finally { clearInterval(heartbeat); res.end() }
  })
  routes.get('/bars', async (_req, res) => {
    const stored = await store.list()
    const rows = [...seeds.map(seed => stored.find(bar => bar.id === seed.id) ?? seed),
      ...stored.filter(bar => !seeds.some(seed => seed.front === bar.front && seed.frontLang === bar.frontLang && seed.backLang === bar.backLang))]
    res.json(rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
  })
  routes.get('/bars/:id', async (req, res) => {
    const bar = await store.getBar(req.params.id) ?? seeds.find(bar => bar.id === req.params.id) ?? await findArchivedBar(req.params.id)
    return bar ? res.json(bar) : res.status(404).json({ error: '银库中没有这根银条' })
  })
  routes.post('/bars/:id/vote', async (req, res) => {
    const input = voteInput.safeParse(req.body)
    if (!input.success) return res.status(400).json({ error: '请选择认可或质疑，说明最多 500 字' })
    const account = await auth.voter(req, res)
    const device = account ?? deviceId(req.get('X-Silver-Device'), true)
    const seed = seeds.find(bar => bar.id === req.params.id) ?? await findArchivedBar(req.params.id)
    if (seed) await store.save(seed)
    let bar: SilverBar | undefined
    try { bar = await store.vote(req.params.id, input.data, device) }
    catch (error) {
      if (account && error instanceof DuplicateVoteError) return res.status(409).json({ error: '你已经为这根银条投过票了。' })
      throw error
    }
    return bar ? res.json(bar) : res.status(404).json({ error: '银库中没有这根银条' })
  })
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof BrowserVoteError || error instanceof DuplicateVoteError || error instanceof VoteNoteLimitError) res.status(409).json({ error: error.message })
    else if (error instanceof DeviceError) res.status(400).json({ error: error.message })
    else if (error instanceof DeviceLimitError) res.status(429).json({ error: error.message })
    else if (error instanceof DemoCacheMiss) res.status(503).json({ error: error.message })
    else if (error instanceof DailyLimitError) res.status(429).json({ error: error.message })
    else if (error instanceof GenerationError) res.status(502).json({ error: error.message })
      else if (error instanceof ForgeQueueTimeout) res.status(503).json({ error: error.message })
    else if (error.type === 'entity.parse.failed') res.status(400).json({ error: '请求体不是有效 JSON' })
    else if (error.type === 'entity.too.large') res.status(413).json({ error: '请求体过大' })
    else res.status(500).json({ error: '服务暂时无法完成请求' })
  }
  routes.use(errors)
  return routes
}
