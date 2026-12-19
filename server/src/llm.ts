import { z } from 'zod'
import { ZhihuClient } from './zhihu/client.js'
import type { Message } from './prompt.js'
import type { Citation } from './retrievers/types.js'

const nonempty = z.string().trim().min(1)
export const generationSchema = z.object({
  front: nonempty, back: nonempty,
  lost: z.array(z.object({ meaning: nonempty, cite: z.array(nonempty), tangibility: z.enum(['high', 'mid', 'low']).optional(),
    dict_quotes: z.record(z.string(),z.string()).optional() })).min(2).max(4), // Legacy field for read compatibility.
  chosen_lost: z.union([z.number().int().min(0).max(3), z.array(z.number().int().min(0).max(3)).max(2)]).optional(),
  selected_lost: z.number().int().min(0).max(3).optional(),
  magic: nonempty, cost: z.string().optional(),
  usageScenario: nonempty.optional(),
  answer: z.string().optional(), // Legacy stored data only; new generation discards it.
  confidence: z.enum(['high', 'mid', 'low']),
})

export function validateContent(content: string, word: string, citations: Citation[]) {
  const text = content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')
  let json: unknown
  try { json = JSON.parse(text) } catch { return { valid: false as const, issues: ['无效 JSON'] } }
  const parsed = generationSchema.extend({ front: z.literal(word) }).safeParse(json)
  if (!parsed.success) return { valid: false as const, issues: parsed.error.issues.map(i => i.path.join('.') + ': ' + i.message) }
  const known = new Set(citations.map(row => row.id))
  const ids = parsed.data.lost.flatMap(layer => layer.cite)
  const unknownIds = [...new Set(ids.filter(id => !known.has(id)))]
  const lost = parsed.data.lost.map(layer => ({ ...layer, cite: [...new Set(layer.cite.filter(id => known.has(id)))] }))
  const confidence = lost.some(layer => !layer.cite.length) ? 'low' as const : parsed.data.confidence
  const {answer:_legacyAnswer,...data}=parsed.data
  return { valid: true as const, citeCount: ids.length, unknownIds, result: { ...data, confidence, lost } }
}

export interface Sampling { temperature: number; top_p?: number }
export function roundSampling() {
  const number = (name: string, fallback: number, max: number) => z.coerce.number().finite().min(0).max(max).parse(process.env[name]?.trim() || fallback)
  return { analysis: { temperature: number('ROUND1_TEMPERATURE', 0.5, 1.5) },
    magic: { temperature: number('ROUND2_TEMPERATURE', 1.0, 1.5), top_p: number('ROUND2_TOP_P', 0.95, 1) } }
}
export interface ModelConfig { provider: 'zhida' | 'openai_compatible'; model: string; base: string; authHeader?: 'Bearer' | 'api-key'; keyEnv?: string; sampling?: Sampling;
  telemetry?: { round: 'select-back' | 'analysis' | 'magic'; fallback: boolean; runId: string } }
function validateBase(base: string) {
  const url = new URL(base)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('模型地址必须是无凭据的 HTTPS 地址')
  return base.replace(/\/+$/, '')
}
export function modelConfig(): ModelConfig {
  const provider = z.enum(['zhida', 'openai_compatible']).parse(process.env.LLM_PROVIDER || 'openai_compatible')
  if (provider === 'zhida') throw new Error('刻银已停止使用知乎直答，请配置 MiMo 或 DeepSeek。')
  const model = process.env.LLM_MODEL || 'mimo-v2.6-pro'
  const base = (process.env.LLM_BASE_URL || 'https://api.xiaomimimo.com/v1').replace(/\/+$/, '')
  if (!model || !base) throw new Error('请配置 LLM_MODEL 和 LLM_BASE_URL')
  return { provider, model, base: validateBase(base), authHeader: z.enum(['Bearer','api-key']).parse(process.env.LLM_AUTH_HEADER || (new URL(base).hostname === 'api.xiaomimimo.com' ? 'api-key' : 'Bearer')), keyEnv: 'LLM_API_KEY' }
}

export function fallbackLlmConfig(): ModelConfig | undefined {
  if (!process.env.FALLBACK_LLM_MODEL) return undefined
  if (!process.env.FALLBACK_LLM_BASE_URL || !process.env.FALLBACK_LLM_API_KEY) throw Error('备用模型配置不完整')
  return { provider: 'openai_compatible', model: process.env.FALLBACK_LLM_MODEL,
    base: validateBase(process.env.FALLBACK_LLM_BASE_URL), keyEnv: 'FALLBACK_LLM_API_KEY',
    authHeader: z.enum(['Bearer','api-key']).parse(process.env.FALLBACK_LLM_AUTH_HEADER || 'Bearer') }
}

export function fallbackConfig() {
  // Retained for historical local scripts. FALLBACK_PROVIDER can no longer enable chat.
  return undefined
}

export async function complete(config: ModelConfig, messages: Message[], client: ZhihuClient) {
  let response: unknown
  let usage: Record<string, any> | undefined
  let success = false
  let httpStatus: number | null = null
  if (config.provider === 'zhida') {
    throw new Error('刻银生成不再调用知乎直答。')
  } else {
    const key = process.env[config.keyEnv || 'LLM_API_KEY']
    if (!key) throw new Error('请配置模型 API Key')
    const startedAt = new Date().toISOString(), started = performance.now()
    try {
      const res = await fetch(config.base + '/chat/completions', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
        headers: { ...(config.authHeader === 'api-key' ? { 'api-key': key } : { Authorization: 'Bearer ' + key }), 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: config.model, messages, stream: false, ...(config.sampling ?? { temperature: 0.7 }),
          response_format: { type: 'json_object' },
          ...(['api.deepseek.com','api.xiaomimimo.com'].includes(new URL(config.base).hostname) ? { thinking: { type: 'disabled' } } : {}) }),
      })
      httpStatus = res.status
      if (!res.ok) throw new Error('模型服务 HTTP ' + res.status)
      response = await res.json()
      if (response && typeof response === 'object' && 'usage' in response && response.usage && typeof response.usage === 'object') usage = response.usage as Record<string, any>
      const parsed = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1) }).safeParse(response)
      if (!parsed.success) throw new Error('模型响应缺少 choices[0].message.content')
      success = true
      return parsed.data.choices[0].message.content
    } finally {
      const tokens = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
      // Allowlist only: never serialize messages, response bodies, headers or errors.
      console.log(JSON.stringify({ event: 'model_usage', timestamp: startedAt, model: config.model,
        round: config.telemetry?.round ?? 'unspecified', runId: config.telemetry?.runId ?? null,
        inputTokens: tokens(usage?.prompt_tokens), outputTokens: tokens(usage?.completion_tokens),
        cachedInputTokens: tokens(usage?.prompt_cache_hit_tokens ?? usage?.prompt_tokens_details?.cached_tokens),
        durationMs: Math.round(performance.now() - started), fallback: config.telemetry?.fallback ?? false, success, httpStatus }))
    }
  }
}
