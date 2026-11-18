import { z } from 'zod'
import { complete, generationSchema, validateContent, type modelConfig } from './llm.js'
import { buildMessages, buildMagicMessages } from './prompt.js'
import { cleanAnswer } from './bar-normalize.js'
import type { Lang, RetrievedCitation } from './retrievers/types.js'
import type { ZhihuClient } from './zhihu/client.js'

const count = (value: string) => Array.from(value.replace(/\s/g, '')).length
const layer = z.object({ meaning: z.string().trim().min(1), cite: z.array(z.string().min(1)), tangibility: z.enum(['high', 'mid', 'low']) })
export const analysisSchema = generationSchema.omit({ magic: true, cost: true, lost: true, chosen_lost: true }).extend({
  lost: z.array(layer).min(2).max(3), chosen_lost: z.number().int().min(0),
}).strict().superRefine((value, ctx) => {
  const chosen = value.lost[value.chosen_lost]
  if (!chosen) ctx.addIssue({ code: 'custom', path: ['chosen_lost'], message: '索引超出 lost' })
  else if (value.lost.some(l => l.tangibility === 'high') && chosen.tangibility !== 'high')
    ctx.addIssue({ code: 'custom', path: ['chosen_lost'], message: '有 high 时优先选 high' })
})
const inscription = (max: number) => z.string().trim().min(1)
  .refine(v => count(v) <= max, `不得超过 ${max} 字`)
  .refine(v => !/从而|亲身体会|真切感到|让人意识到|掌心|指尖/.test(v), '含禁用措辞')
  .refine(v => !/[。！？!?][\s\S]*\S/.test(v), '只能写一句话')
const effect = z.object({ magic: inscription(30), cost: inscription(20) }).strict()
export const magicSchema = effect.extend({ candidates: z.array(effect).length(3), selected: z.number().int().min(0).max(2) })
  .strict().refine(v => v.magic === v.candidates[v.selected].magic && v.cost === v.candidates[v.selected].cost,
    'magic/cost 必须逐字复制同一个选定候选')

function json(content: string) { return JSON.parse(content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')) }
export function analysisOnly(answer: string) {
  return cleanAnswer(answer).split(/(?<=[。！？!?；;])|\n+/u)
    .filter(sentence => !/银条|刻银|魔法(?:效果|是|能|会)|代价(?:是|为)|施法|咒语/.test(sentence)).join('').trim()
}
export function validateAnalysis(content: string, word: string, citations: RetrievedCitation[]) {
  const raw = json(content)
  if (typeof raw.answer === 'string') raw.answer = analysisOnly(raw.answer)
  const data = analysisSchema.parse(raw)
  if (data.front !== word) throw Error('front 与输入不一致')
  const known = new Set(citations.map(c => c.id))
  if (data.lost.some(l => l.cite.some(id => !known.has(id)))) throw Error('出现未知引用 ID')
  return data
}

export interface Round { stage: 'analysis' | 'magic'; messages: ReturnType<typeof buildMessages>; content?: string; elapsedMs: number; error?: string }
export async function twoRound(config: ReturnType<typeof modelConfig>, word: string, source: Lang, target: Lang,
  citations: RetrievedCitation[], client: ZhihuClient, record: (round: Round) => void | Promise<void> = () => {}) {
  async function call(stage: Round['stage'], messages: Round['messages']) {
    const started = performance.now()
    let content: string
    try { content = await complete(config, messages, client) }
    catch (error) {
      await record({ stage, messages, elapsedMs: Math.round(performance.now() - started), error: error instanceof Error ? error.message : '调用失败' })
      throw error
    }
    await record({ stage, messages, content, elapsedMs: Math.round(performance.now() - started) })
    return content
  }
  const analysis = validateAnalysis(await call('analysis', buildMessages(word, source, target, citations)), word, citations)
  const magic = magicSchema.parse(json(await call('magic', buildMagicMessages(word, analysis.back, analysis.lost[analysis.chosen_lost].meaning))))
  const result = validateContent(JSON.stringify({ ...analysis, magic: magic.magic, cost: magic.cost }), word, citations)
  if (!result.valid) throw Error(result.issues.join('；'))
  if (result.unknownIds.length) throw Error('出现未知引用 ID')
  return { result: result.result, analysis, magic }
}
