import { createHash, randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { z } from 'zod'
import { configureRetrieval } from './retrievers/configured.js'
import { displayCitation } from './retrievers/types.js'
import type { ForgeInput, ForgeStage, SilverBar, Store } from './stores/types.js'
import { ZhihuClient, ZhihuError } from './zhihu/client.js'
import { systemPrompt, magicPrompt } from './prompt.js'
import { twoRound, type Round } from './two-round.js'
import { fallbackConfig, fallbackLlmConfig, modelConfig, roundSampling } from './llm.js'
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

export async function generate(input: ForgeInput, storage: Store, retrieval: ReturnType<typeof configureRetrieval>, trial?: string, device?: string, onStage?: (stage: ForgeStage) => void) {
  const { word, sourceLang: source, targetLang: target } = input
  const saved = await findVaultBar(input) ?? (demoMode() ? await storage.findLatest(input) : undefined)
  if (saved) return { provider: /^(deepseek|mimo)/.test(saved.provider || '') ? 'openai_compatible' : saved.provider?.startsWith('zhida') ? 'zhida' : 'unknown',
    model: saved.provider || 'historical-demo', word, source, target, trial, elapsedMs: 0, citations: saved.citations,
    attempts: [], result: saved, limited: false, timedOut: false, fromCache: true }
  if (demoMode()) throw new DemoCacheMiss()
  const config = modelConfig()
  const fallback = config.provider !== 'zhida' ? fallbackConfig() : undefined
  const secondary = config.provider !== 'zhida' ? fallbackLlmConfig() : undefined
  const { retriever, client } = retrieval
  const store = storage.forgeCache
  const secret = process.env.ZHIHU_ACCESS_SECRET || ''
  const normalKey = hash([8, systemPrompt, magicPrompt, config, secondary, fallback, roundSampling(), word, source, target, process.env.RETRIEVER || 'zhihu', process.env.ZHIHU_KB_ID,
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
  onStage?.('search')
  const citations = await retriever.search(word, source, target, true)
  const zhihu = client ?? new ZhihuClient(secret, store)
  const attempts = []
  let result
  let limited = false
  let timedOut = false
  let actual = config
  // 每个 provider 至多尝试一套两轮流程；30001 立即停止。
  const candidates = trial ? [config] : fallback ? [config, fallback] : [config]
  for (const candidate of candidates) {
    actual = candidate
    const began = performance.now()
    const rounds: Round[] = []
    try {
      const generated = await twoRound(candidate, word, source, target, citations, zhihu, round => { rounds.push(round) }, undefined,
        { fallbacks: !trial && candidate.provider !== 'zhida' && secondary ? [secondary] : [], onStage })
      actual = { ...candidate, ...generated.models.magic }
      attempts.push({ provider: candidate.provider, model: candidate.model, elapsedMs: Math.round(performance.now() - began),
        received: true, zodPassed: true, rounds, models: generated.models, analysis: generated.analysis, magic: generated.magic })
      limited = false
      timedOut = false
      result = { ...generated.result, provider: [...new Set(Object.values(generated.models).map(m => m.model))].join(' + '), frontLang: source, backLang: target, citations: citations.map(displayCitation),
        id: randomUUID(), endorse: 0, challenge: 0, notes: [], createdAt: new Date().toISOString() }
      break
    } catch (error) {
      limited = error instanceof ZhihuError && error.limited
      timedOut ||= error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)
      attempts.push({ provider: candidate.provider, model: candidate.model, elapsedMs: Math.round(performance.now() - began),
        received: rounds.some(r => r.content !== undefined), zodPassed: false, rounds,
        error: error instanceof Error ? error.message : '两轮生成失败' })
      if (limited || candidate.provider === 'zhida') break
    }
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
