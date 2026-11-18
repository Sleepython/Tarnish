import { z } from 'zod'
import { ZhihuClient } from './zhihu/client.js'
import type { Message } from './prompt.js'
import type { Citation } from './retrievers/types.js'
import { cleanAnswer } from './bar-normalize.js'

const nonempty = z.string().trim().min(1)
const answerLength = (text: string) => Array.from(text.replace(/\s/g, '')).length
export const generationSchema = z.object({
  front: nonempty, back: nonempty,
  lost: z.array(z.object({ meaning: nonempty, cite: z.array(nonempty), tangibility: z.enum(['high', 'mid', 'low']).optional() })).min(2).max(3),
  chosen_lost: z.union([z.number().int().min(0).max(2), z.array(z.number().int().min(0).max(2)).max(2)]).optional(),
  selected_lost: z.number().int().min(0).max(2).optional(),
  magic: nonempty, cost: nonempty,
  answer: nonempty.refine(text => {
    const length = answerLength(text)
    return length >= 200 && length <= 800
  }, 'answer 必须为 200–800 个非空白字符'),
  confidence: z.enum(['high', 'mid', 'low']),
})

export function validateContent(content: string, word: string, citations: Citation[]) {
  const text = content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')
  let json: unknown
  try { json = JSON.parse(text) } catch { return { valid: false as const, issues: ['无效 JSON'] } }
  if (json && typeof json === 'object' && 'answer' in json && typeof json.answer === 'string')
    json.answer = cleanAnswer(json.answer)
  const parsed = generationSchema.extend({ front: z.literal(word) }).safeParse(json)
  if (!parsed.success) return { valid: false as const, issues: parsed.error.issues.map(i => i.path.join('.') + ': ' + i.message) }
  const known = new Set(citations.map(row => row.id))
  const ids = parsed.data.lost.flatMap(layer => layer.cite)
  const unknownIds = [...new Set(ids.filter(id => !known.has(id)))]
  const lost = parsed.data.lost.map(layer => ({ ...layer, cite: [...new Set(layer.cite.filter(id => known.has(id)))] }))
  const confidence = lost.some(layer => !layer.cite.length) ? 'low' as const : parsed.data.confidence
  const answer = finishAnswer(parsed.data.answer, parsed.data.magic)
  if (!generationSchema.shape.answer.safeParse(answer).success)
    return { valid: false as const, issues: ['answer 加上固定魔法结尾后须为 200–800 个非空白字符'] }
  const rawLength = answerLength(parsed.data.answer), finalLength = answerLength(answer)
  if (Math.min(rawLength, finalLength) < 300)
    console.warn(`answer 低于建议的 300 字（原文 ${rawLength}，定稿 ${finalLength}），已达 200 字下限，校验通过`)
  if (Math.max(rawLength, finalLength) > 500)
    console.warn(`answer 超过建议的 500 字（原文 ${rawLength}，定稿 ${finalLength}），校验通过`)
  return { valid: true as const, citeCount: ids.length, unknownIds, result: { ...parsed.data, answer, confidence, lost } }
}

export function finishAnswer(answer: string, magic: string) {
  // 老样本偶尔在魔法句之后附一条署名说明，保留说明并将魔法句移到最后。
  let body = cleanAnswer(answer)
  const note = body.match(/（作者信息[：:][^（）]*）$/u)?.[0] ?? ''
  body = body.slice(0, body.length - note.length).trimEnd()
  const label = /(?:^|(?<=[。！？.!?\n]))\s*(?:(?:本条|这根|这条|本根|该)银条的)?魔法效果(?:是|为)?\s*[：:]?\s*[^。！？\n]+[。！？]?$/u
  if (body.endsWith(magic)) {
    body = body.slice(0, -magic.length).replace(/(?:(?:这根|这条|本条|本根|该)银条的)?魔法效果(?:是|为)?\s*[：:]?\s*$/u, '')
  } else {
    body = body.replace(label, '')
  }
  return [body.trimEnd() + note, '本条银条的魔法效果是：' + magic].filter(Boolean).join('\n\n')
}

export function modelConfig() {
  const provider = z.enum(['zhida', 'openai_compatible']).parse(process.env.LLM_PROVIDER || 'openai_compatible')
  const zhida = provider === 'zhida'
  const model = process.env.LLM_MODEL || (zhida ? 'zhida-fast-1p5' : 'deepseek-flash')
  const base = (process.env.LLM_BASE_URL || (zhida ? 'https://developer.zhihu.com/v1' : 'https://api.deepseek.com')).replace(/\/+$/, '')
  if (!model || !base) throw new Error('请配置 LLM_MODEL 和 LLM_BASE_URL')
  if (zhida && base !== 'https://developer.zhihu.com/v1') throw new Error('直答需要知乎官方 v1 地址')
  const url = new URL(base)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('模型地址必须是无凭据的 HTTPS 地址')
  return { provider, model, base }
}

export function fallbackConfig() {
  const provider = process.env.FALLBACK_PROVIDER ?? 'zhida'
  if (provider && provider !== 'zhida') throw new Error('FALLBACK_PROVIDER 目前只支持 zhida')
  return provider ? { provider: 'zhida' as const, model: 'zhida-fast-1p5', base: 'https://developer.zhihu.com/v1' } : undefined
}

export async function complete(config: ReturnType<typeof modelConfig>, messages: Message[], client: ZhihuClient) {
  let response: unknown
  if (config.provider === 'zhida') {
    response = await client.chat(config.model, messages)
  } else {
    if (!process.env.LLM_API_KEY) throw new Error('请配置 LLM_API_KEY')
    const res = await fetch(config.base + '/chat/completions', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { Authorization: 'Bearer ' + process.env.LLM_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: config.model, messages, stream: false, temperature: 0.7,
        response_format: { type: 'json_object' },
        ...(new URL(config.base).hostname === 'api.deepseek.com' ? { thinking: { type: 'disabled' } } : {}) }),
    })
    if (!res.ok) throw new Error('模型服务 HTTP ' + res.status)
    response = await res.json()
  }
  const parsed = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1) }).safeParse(response)
  if (!parsed.success) throw new Error('模型响应缺少 choices[0].message.content')
  return parsed.data.choices[0].message.content
}
