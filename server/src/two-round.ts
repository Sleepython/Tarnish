import { z } from 'zod'
import { complete, generationSchema, validateContent, type modelConfig } from './llm.js'
import { buildMessages, buildMagicMessages } from './prompt.js'
import { cleanAnswer } from './bar-normalize.js'
import type { Lang, RetrievedCitation } from './retrievers/types.js'
import type { ZhihuClient } from './zhihu/client.js'

const count = (value: string) => Array.from(value.replace(/\s/g, '')).length
const layer = z.object({ meaning: z.string().trim().min(1), cite: z.array(z.string().min(1)), tangibility: z.enum(['high', 'mid', 'low']),
  exclusive_to_front: z.boolean(), absence_reason: z.string().trim().min(1) })
const rank = { high: 3, mid: 2, low: 1 }
export const analysisSchema = generationSchema.omit({ magic: true, cost: true, lost: true, chosen_lost: true, selected_lost: true }).extend({
  lost: z.array(layer).min(2).max(3), chosen_lost: z.array(z.number().int().min(0).max(2)).max(2),
}).strict().superRefine((value, ctx) => {
  const eligible = value.lost.map((l, index) => ({ ...l, index })).filter(l => l.exclusive_to_front)
  const chosen = value.chosen_lost.map(i => value.lost[i])
  if (new Set(value.chosen_lost).size !== value.chosen_lost.length || chosen.some(l => !l?.exclusive_to_front))
    ctx.addIssue({ code: 'custom', path: ['chosen_lost'], message: '必须选不重复、译词完全不具备的有效层' })
  else if (chosen.length !== Math.min(2, eligible.length)
    || eligible.some(l => !value.chosen_lost.includes(l.index) && chosen.some(c => rank[c.tangibility] < rank[l.tangibility])))
    ctx.addIssue({ code: 'custom', path: ['chosen_lost'], message: '须选合格层中 tangibility 最高的前两层' })
})
const inscription = (max: number) => z.string().trim().min(1)
  .refine(v => count(v) <= max, `不得超过 ${max} 字`)
  .refine(v => !/从而|亲身体会|真切感到|让人意识到|掌心|指尖/.test(v), '含禁用措辞')
  .refine(v => !/[。！？!?][\s\S]*\S/.test(v), '只能写一句话')
// 这里只拦截明确的条件/效果限制；代价是否合理仍需人工语义复核。
const cost = inscription(20).refine(v => !/^(?:每次持续|效果持续|离开.*(?:失效|消失)|每次只能|只能对|仅对|只对|每[天周月年日].*(?:可用|使用)\d*次)/u.test(v), 'cost 不能只是使用条件或效果限制')
const effect = z.object({ magic: inscription(30), cost }).strict()
const candidate = effect.extend({ lost_index: z.number().int().min(0).max(2) })
export const magicSchema = effect.extend({ candidates: z.array(candidate).min(1).max(4), selected: z.number().int().min(0).max(3), selected_lost: z.number().int().min(0).max(2) })
  .strict().refine(v => v.magic === v.candidates[v.selected]?.magic && v.cost === v.candidates[v.selected]?.cost
    && v.selected_lost === v.candidates[v.selected]?.lost_index,
    'magic/cost 必须逐字复制同一个选定候选')

export function filterMagic(raw: unknown, chosen: number[]) {
  const envelope = z.object({ candidates: z.array(z.unknown()).min(1).max(4), selected: z.unknown().optional() }).parse(raw)
  const originalSelected = typeof envelope.selected === 'number' && Number.isInteger(envelope.selected) ? envelope.selected : null
  const rejected: { index: number; issues: string[] }[] = []
  const valid: { index: number; data: z.infer<typeof candidate> }[] = []
  envelope.candidates.forEach((value, index) => {
    const parsed = candidate.safeParse(value)
    if (!parsed.success) rejected.push({ index, issues: parsed.error.issues.map(i => i.path.join('.') + ': ' + i.message) })
    else if (!chosen.includes(parsed.data.lost_index)) rejected.push({ index, issues: ['不是选定的来源层'] })
    else valid.push({ index, data: parsed.data })
  })
  if (!valid.length) throw Error('所有魔法候选均不合格：' + JSON.stringify(rejected))
  const selected = Math.max(0, valid.findIndex(c => c.index === originalSelected))
  const picked = valid[selected]
  return { magic: magicSchema.parse({ candidates: valid.map(c => c.data), selected,
    selected_lost: picked.data.lost_index, magic: picked.data.magic, cost: picked.data.cost }),
    filtering: { rejected, originalSelected, selectedOriginalIndex: picked.index } }
}

function json(content: string) { return JSON.parse(content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')) }
class AnalysisFormatError extends Error {}
export function analysisOnly(answer: string) {
  return cleanAnswer(answer).split(/(?<=[。！？!?；;])|\n+/u)
    .filter(sentence => !/银条|刻银|魔法(?:效果|是|能|会)|代价(?:是|为)|施法|咒语/.test(sentence)).join('').trim()
}
export function validateAnalysis(content: string, word: string, citations: RetrievedCitation[]) {
  let raw
  try { raw = json(content) } catch { throw new AnalysisFormatError('第一轮不是有效 JSON') }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new AnalysisFormatError('第一轮缺少必填字段对象')
  if (raw.confidence === undefined) raw.confidence = Array.isArray(raw.lost) && raw.lost.length > 0
    && raw.lost.every((l: { cite?: unknown[] }) => Array.isArray(l?.cite) && l.cite.length > 0) ? 'mid' : 'low'
  if (typeof raw.answer === 'string') raw.answer = analysisOnly(raw.answer)
  const parsed = analysisSchema.safeParse(raw)
  if (!parsed.success) {
    const missing = parsed.error.issues.filter(issue => issue.path.length > 0
      && issue.path.reduce((value: any, key) => value?.[key], raw) === undefined)
    if (missing.length) throw new AnalysisFormatError('第一轮缺少必填字段：' + missing.map(i => i.path.join('.')).join('、'))
    throw parsed.error
  }
  const data = parsed.data
  if (data.front !== word) throw Error('front 与输入不一致')
  const known = new Set(citations.map(c => c.id))
  if (data.lost.some(l => l.cite.some(id => !known.has(id)))) throw Error('出现未知引用 ID')
  return data
}

export interface Round { stage: 'analysis' | 'magic'; attempt: number; messages: ReturnType<typeof buildMessages>; content?: string; elapsedMs: number; error?: string }
export async function twoRound(config: ReturnType<typeof modelConfig>, word: string, source: Lang, target: Lang,
  citations: RetrievedCitation[], client: ZhihuClient, record: (round: Round) => void | Promise<void> = () => {}, request = complete) {
  async function call(stage: Round['stage'], messages: Round['messages'], attempt = 1) {
    const started = performance.now()
    let content: string
    try { content = await request(config, messages, client) }
    catch (error) {
      await record({ stage, attempt, messages, elapsedMs: Math.round(performance.now() - started), error: error instanceof Error ? error.message : '调用失败' })
      throw error
    }
    await record({ stage, attempt, messages, content, elapsedMs: Math.round(performance.now() - started) })
    return content
  }
  const messages = buildMessages(word, source, target, citations)
  let analysis: z.infer<typeof analysisSchema>
  try { analysis = validateAnalysis(await call('analysis', messages), word, citations) }
  catch (error) {
    if (!(error instanceof AnalysisFormatError)) throw error
    analysis = validateAnalysis(await call('analysis', [...messages, { role: 'user', content:
      `${error.message}。请按系统指定结构重新输出完整 JSON，保留全部必填字段。这是唯一一次格式重试。` }], 2), word, citations)
  }
  if (!analysis.chosen_lost.length) throw Error('没有译词完全不具备的合格来源层，停止魔法生成')
  const layers = analysis.chosen_lost.map(index => ({ index, meaning: analysis.lost[index].meaning }))
  const { magic, filtering } = filterMagic(json(await call('magic', buildMagicMessages(word, analysis.back, layers))), analysis.chosen_lost)
  const result = validateContent(JSON.stringify({ ...analysis, magic: magic.magic, cost: magic.cost, selected_lost: magic.selected_lost }), word, citations)
  if (!result.valid) throw Error(result.issues.join('；'))
  if (result.unknownIds.length) throw Error('出现未知引用 ID')
  return { result: result.result, analysis, magic, filtering }
}
