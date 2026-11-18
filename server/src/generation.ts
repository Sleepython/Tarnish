import { createHash, randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { z } from 'zod'
import { configureRetrieval } from './retrievers/configured.js'
import { displayCitation } from './retrievers/types.js'
import type { ForgeInput, SilverBar, Store } from './stores/types.js'
import { ZhihuClient, ZhihuError } from './zhihu/client.js'
import { buildMessages, systemPrompt } from './prompt.js'
import { complete, fallbackConfig, modelConfig, validateContent } from './llm.js'
import { reserveForge } from './daily-limit.js'
import { reserveDevice } from './live-mode.js'
import { DemoCacheMiss, demoMode, findVaultBar } from './demo.js'
import { normalizeBar, sourceLanguage } from './bar-normalize.js'

const lang = z.enum(['zh','en','yue','ja','it','other'])
export const forgeInput = z.object({
  word: z.string().trim().min(1).refine(w => Array.from(w).length <= 20),
  sourceLang: lang, targetLang: lang,
}).transform(input => ({ ...input, sourceLang: sourceLanguage(input.word, input.sourceLang) }))
  .refine(input => input.sourceLang !== input.targetLang)
interface GenerationRecord {
  provider: string; model: string; word: string; source: string; target: string; trial?: string
  elapsedMs: number; citations: SilverBar['citations']; attempts: unknown[]
  result: SilverBar | null; limited: boolean; timedOut?: boolean
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export async function generate(input: ForgeInput, storage: Store, retrieval: ReturnType<typeof configureRetrieval>, trial?: string, device?: string) {
  const { word, sourceLang: source, targetLang: target } = input
  const saved = await findVaultBar(input) ?? (demoMode() ? await storage.findLatest(input) : undefined)
  if (saved) return { provider: saved.provider?.startsWith('deepseek') ? 'openai_compatible' : saved.provider?.startsWith('zhida') ? 'zhida' : 'unknown',
    model: saved.provider || 'historical-demo', word, source, target, trial, elapsedMs: 0, citations: saved.citations,
    attempts: [], result: saved, limited: false, timedOut: false, fromCache: true }
  if (demoMode()) throw new DemoCacheMiss()
  const config = modelConfig()
  const fallback = config.provider !== 'zhida' ? fallbackConfig() : undefined
  const { retriever, client } = retrieval
  const store = storage.forgeCache
  const secret = process.env.ZHIHU_ACCESS_SECRET || ''
  const normalKey = hash([5, systemPrompt, config, fallback, word, source, target, process.env.RETRIEVER || 'zhihu', process.env.ZHIHU_KB_ID,
    hash(secret), process.env.LLM_JSON_MODE === 'true'])
  const key = trial ? hash([normalKey, 'trial', trial]) : normalKey
  const cached = await store.get(key)
  if (cached) {
    const record = cached.data as GenerationRecord
    return { ...record, result: record.result ? normalizeBar(record.result) : null, fromCache: true }
  }
  await reserveDevice(store, device)
  await reserveForge(store)
  const start = performance.now()
  const citations = await retriever.search(word, source, target, true)
  const messages = buildMessages(word, source, target, citations)
  const zhihu = client ?? new ZhihuClient(secret, store)
  const attempts = []
  let result
  let limited = false
  let timedOut = false
  let actual = config
  // 编号验收只调用一次；正常请求主模型一次，必要时直答降级一次。
  const candidates = trial ? [config] : fallback ? [config, fallback]
    : config.provider === 'zhida' ? [config, config] : [config]
  for (const candidate of candidates) {
    actual = candidate
    const began = performance.now()
    let content: string
    try { content = await complete(candidate, messages, zhihu) }
    catch (error) {
      limited = error instanceof ZhihuError && error.limited
      timedOut ||= error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)
      attempts.push({ provider: candidate.provider, model: candidate.model, elapsedMs: Math.round(performance.now() - began), received: false,
        error: error instanceof Error ? error.message : '模型调用失败' })
      if (limited || candidate.provider === 'zhida') break
      continue
    }
    const validation = validateContent(content, word, citations)
    const elapsedMs = Math.round(performance.now() - began)
    if (validation.valid) {
      attempts.push({ provider: candidate.provider, model: candidate.model, elapsedMs, received: true, zodPassed: true, citeCount: validation.citeCount, unknownIds: validation.unknownIds, content })
      limited = false
      timedOut = false
      result = { ...validation.result, provider: candidate.model, frontLang: source, backLang: target, citations: citations.map(displayCitation),
        id: randomUUID(), endorse: 0, challenge: 0, notes: [], createdAt: new Date().toISOString() }
      break
    }
    attempts.push({ provider: candidate.provider, model: candidate.model, elapsedMs, received: true, zodPassed: false, issues: validation.issues, content })
    if (config.provider === 'zhida')
      messages[1] = { role: 'user', content: messages[1].content + '\n请重新生成完整 JSON。上次的问题：' + validation.issues.join('；') }
  }
  const record = { provider: actual.provider, model: actual.model, word, source, target, trial,
    elapsedMs: Math.round(performance.now() - start), citations, attempts, result: result ?? null, limited, timedOut }
  const entry = { expiresAt: Date.now() + 86_400_000, data: record }
  // 普通失败短时保留，避免反复点击又消耗额度；编号验收连失败也完整保留 24 小时。
  if (!trial && !result) entry.expiresAt = Date.now() + 60_000
  await store.put(key, entry)
  if (trial && result) await store.put(normalKey, entry)
  return { ...record, fromCache: false }
}
