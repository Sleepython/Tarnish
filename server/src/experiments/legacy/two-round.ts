// Frozen stage3–6 protocol, retained only for historical offline replay.
import { z } from 'zod'
import { complete, generationSchema, validateContent, roundSampling, type Sampling, type ModelConfig } from './llm.js'
import { ZhihuError } from '../../zhihu/client.js'
import { buildMessages, buildMagicMessages } from './prompt.js'
import { cleanAnswer } from '../../bar-normalize.js'
import { firstRoundCitations } from '../../retrievers/forge-evidence.js'
import { checkDictionaryQuotes } from '../../retrievers/dictionary-quotes.js'
import type { Lang, RetrievedCitation } from '../../retrievers/types.js'
import type { ZhihuClient } from '../../zhihu/client.js'

const count = (value: string) => Array.from(value.replace(/\s/g, '')).length
const layer = z.object({ meaning: z.string().trim().min(1), cite: z.array(z.string().min(1)), tangibility: z.enum(['high', 'mid', 'low']), dict_quotes: z.record(z.string(), z.string()).optional(),
  retained: z.enum(['完全保留', '部分保留', '完全丢失']), gap: z.string().trim() })
  .superRefine((value, ctx) => {
    if ((value.retained === '完全保留') !== (value.gap.length === 0))
      ctx.addIssue({ code: 'custom', path: ['gap'], message: '完全保留时 gap 须为空，其余须非空' })
  })
const rank = { high: 3, mid: 2, low: 1 }
export const analysisSchema = generationSchema.omit({ magic: true, cost: true, usageScenario: true, lost: true, chosen_lost: true, selected_lost: true, droppedDictCites: true }).extend({
  lost: z.array(layer).min(2).max(4), chosen_lost: z.array(z.number().int().min(0).max(3)).max(2),
}).strict().superRefine((value, ctx) => {
  const eligible = value.lost.map((l, index) => ({ ...l, index })).filter(l => l.retained !== '完全保留')
  const chosen = value.chosen_lost.map(i => value.lost[i])
  if (new Set(value.chosen_lost).size !== value.chosen_lost.length || chosen.some(l => !l || l.retained === '完全保留'))
    ctx.addIssue({ code: 'custom', path: ['chosen_lost'], message: '必须选不重复、尚有意义丢失的有效层' })
  else if (chosen.length !== Math.min(2, eligible.length)
    || eligible.some(l => !value.chosen_lost.includes(l.index) && chosen.some(c => rank[c.tangibility] < rank[l.tangibility])))
    ctx.addIssue({ code: 'custom', path: ['chosen_lost'], message: '须选合格层中 tangibility 最高的前两层' })
})
const inscription = (max: number) => z.string().trim().min(1)
  .refine(v => count(v) <= max, `不得超过 ${max} 字`)
  .refine(v => !/从而|亲身体会|真切感到|让人意识到|掌心|指尖/.test(v), '含禁用措辞')
  .refine(v => !/[。！？!?][\s\S]*\S/.test(v), '只能写一句话')
// 保留已有动作，并覆盖用户列出的十类动作、常见变体及“浸入”验收用例。
const silverAction = /^(?:贴(?:在|近|上|到|于)|放(?:在|进|入|到|于)|按(?:在|住|于)|夹(?:在|进|入|于)|插(?:在|进|入|于)|埋(?:在|进|入|于)|握(?:着|住|于)|缠(?:在|住|于)|敲(?:在|击)|刻(?:在|入)|塞(?:在|进|入)|搭(?:在|上)|盖在|搁在|压(?:在|住)|系(?:在|上|于)|垫在|裹在|围在|持|挂(?:在|上)|绑在|浸(?:入|在)|置(?:于|入)|抵(?:住|在)|靠(?:近|在)|掷(?:入|进|向)|抛(?:入|进|向)|撒(?:在|向|入)|交给|递给|触碰|触及|划过|掠过|悬在)/u
const otherCarrier = /(?:用|借助|通过|手持|持|握着|拿着|挥动|佩戴|戴上)(?:一[枚根面张块条个]?|这[枚根面张块条个]?|该)?(?:魔法|小)?(?:徽章|绳子?|镜子?|薄片|印章|符纸|法杖|魔杖|护符)/u
export function usesSilverBar(text: string) {
  const action = text.trim().replace(/^(?:将|把)?银条(?:轻轻|轻)?/u, '').replace(/^手持银条/u, '持银条')
  return silverAction.test(action) && !otherCarrier.test(text)
    && !/银条(?:化为|变成|变为|制成)/u.test(text)
}
const effect = z.object({ magic: inscription(30).refine(usesSilverBar, '须以银条操作起句，不得另用其他器物施法') }).strict()
const candidate = effect.extend({ lost_index: z.number().int().min(0).max(3), who_needs_it: z.string().trim().min(1) })
export const magicSchema = effect.extend({ candidates: z.array(candidate).min(1).max(4), selected: z.number().int().min(0).max(3), selected_lost: z.number().int().min(0).max(3) })
  .strict().refine(v => v.magic === v.candidates[v.selected]?.magic
    && v.selected_lost === v.candidates[v.selected]?.lost_index,
    'magic 必须逐字复制选定候选')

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
    selected_lost: picked.data.lost_index, magic: picked.data.magic }),
    filtering: { rejected, originalSelected, selectedOriginalIndex: picked.index } }
}

function json(content: string) { return JSON.parse(content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')) }
class AnalysisFormatError extends Error {}
export function analysisOnly(answer: string) {
  return cleanAnswer(answer).split(/(?<=[。！？!?；;])|\n+/u)
    .filter(sentence => !/银条|刻银|魔法(?:效果|是|能|会)|代价(?:是|为)|施法|咒语/.test(sentence)).join('').trim()
}
export function validateAnalysis(content: string, word: string, citations: RetrievedCitation[], fixedBack?: string) {
  let raw
  try { raw = json(content) } catch { throw new AnalysisFormatError('第一轮不是有效 JSON') }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new AnalysisFormatError('第一轮缺少必填字段对象')
  const checked = Array.isArray(raw.lost) ? checkDictionaryQuotes(raw.lost, firstRoundCitations(citations)) : { lost: raw.lost, droppedDictCites: [] }
  raw.lost = checked.lost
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
  if (fixedBack !== undefined && data.back !== fixedBack) throw Error('back 与已选译词不一致')
  const known = new Set(firstRoundCitations(citations).map(c => c.id))
  if (data.lost.some(l => l.cite.some(id => !known.has(id)))) throw Error('出现未知引用 ID')
  return { ...data, ...(checked.droppedDictCites.length ? { droppedDictCites: checked.droppedDictCites } : {}) }
}

export interface Round { stage: 'analysis' | 'magic'; attempt: number; provider: string; model: string; sampling?: Sampling; messages: ReturnType<typeof buildMessages>; content?: string; elapsedMs: number; error?: string }
export async function twoRound(config: ModelConfig, word: string, source: Lang, target: Lang,
  citations: RetrievedCitation[], client: ZhihuClient, record: (round: Round) => void | Promise<void> = () => {}, request = complete,
  options: { fallbacks?: ModelConfig[]; onStage?: (stage: Round['stage']) => void; fixedBack?: string } = {}) {
  citations = firstRoundCitations(citations)
  const sampling = roundSampling()
  async function call(actual: ModelConfig, stage: Round['stage'], messages: Round['messages'], attempt = 1) {
    actual = { ...actual, sampling: actual.provider === 'zhida' ? undefined : sampling[stage] }
    const started = performance.now()
    let content: string
    try { content = await request(actual, messages, client) }
    catch (error) {
      await record({ stage, attempt, provider: actual.provider, model: actual.model, sampling: actual.sampling, messages, elapsedMs: Math.round(performance.now() - started), error: error instanceof Error ? error.message : '调用失败' })
      throw error
    }
    await record({ stage, attempt, provider: actual.provider, model: actual.model, sampling: actual.sampling, messages, content, elapsedMs: Math.round(performance.now() - started) })
    return content
  }
  async function stage<T>(name: Round['stage'], messages: Round['messages'], validate: (text: string) => T) {
    options.onStage?.(name)
    let failure: unknown
    for (const actual of [config, ...(options.fallbacks ?? [])]) {
      try {
        let value: T
        try { value = validate(await call(actual, name, messages)) }
        catch (error) {
          if (name !== 'analysis' || !(error instanceof AnalysisFormatError)) throw error
          value = validate(await call(actual, name, [...messages, { role: 'user', content:
            `${error.message}。请按系统指定结构重新输出完整 JSON，保留全部必填字段。这是唯一一次格式重试。` }], 2))
        }
        return { value, model: actual.model, provider: actual.provider }
      } catch (error) {
        if (error instanceof ZhihuError && error.limited) throw error
        failure = error
      }
    }
    throw failure
  }
  const first = await stage('analysis', buildMessages(word, source, target, citations, options.fixedBack), text => validateAnalysis(text, word, citations, options.fixedBack))
  const analysis = first.value
  if (!analysis.chosen_lost.length) throw Error('没有尚有意义丢失的合格来源层，停止魔法生成')
  const layers = analysis.chosen_lost.map(index => ({ index, meaning: analysis.lost[index].meaning, gap: analysis.lost[index].gap }))
  const second = await stage('magic', buildMagicMessages(word, analysis.back, layers), text => filterMagic(json(text), analysis.chosen_lost))
  const { magic, filtering } = second.value
  const result = validateContent(JSON.stringify({ ...analysis, magic: magic.magic, selected_lost: magic.selected_lost,
    usageScenario: magic.candidates[magic.selected].who_needs_it }), word, citations)
  if (!result.valid) throw Error(result.issues.join('；'))
  if (result.unknownIds.length) throw Error('出现未知引用 ID')
  return { result: result.result, analysis, magic, filtering,
    models: { analysis: { model: first.model, provider: first.provider }, magic: { model: second.model, provider: second.provider } } }
}
