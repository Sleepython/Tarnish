// Offline experiment only. No application route/generation entry imports this module.
import { z } from 'zod'
import { complete, roundSampling, type ModelConfig } from './legacy/llm.js'
import { buildMessages, type Message } from './legacy/prompt.js'
import { twoRound, type Round } from './legacy/two-round.js'
import { ZhihuError, type ZhihuClient } from '../zhihu/client.js'
import { lookup, lookupForForge, type DictEvidence, type DictEntry } from '../retrievers/dictionary.js'
import { compactDictionaryEvidence, emptyDictionary } from '../retrievers/forge-evidence.js'
import { isDictionaryCitation, type Lang, type RetrievedCitation } from '../retrievers/types.js'

export type ExperimentRound = Omit<Round, 'stage'> & { stage: Round['stage'] | 'select-back' }
const norm = (value: string) => value.trim().toLowerCase()
const selectionSchema = z.object({ back: z.string().trim().min(1).max(30)
  .refine(value => !/[\/、()（）\r\n]/u.test(value), '只选一个词或短语，不列备选') }).strict()
class SelectionFormatError extends Error {}
export function validateSelectedBack(content: string) {
  let raw
  try { raw = JSON.parse(content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')) }
  catch { throw new SelectionFormatError('选译词步骤不是有效 JSON') }
  if (!raw || typeof raw !== 'object' || raw.back === undefined) throw new SelectionFormatError('选译词步骤缺少 back')
  return selectionSchema.parse(raw).back
}
export function selectionMessages(word: string, source: Lang, target: Lang, citations: RetrievedCitation[], evidence: DictEvidence): Message[] {
  const cards = compactDictionaryEvidence(evidence, { preserveExplanations: true }).filter(c => c.dictionaryRole === 'source')
  return [{ role: 'system', content: '只选择译词，不分析丢失的意义，不设计魔法。back 只写一个词或短语：从贴近原意的目标语言译法中选最常用的一个，不用斜杠、顿号或括号列备选。知乎摘录和原词词典释义供参考。只返回 JSON：{"back":"译词"}。' },
    buildMessages(word, source, target, [...citations.filter(c => !isDictionaryCitation(c)), ...cards])[1]]
}
export function selectedBackCards(evidence: DictEvidence, back: string, entry: DictEntry | null) {
  const candidates = evidence.candidates.filter(c => norm(c.word) !== norm(back)).slice(0, 2)
  const other = compactDictionaryEvidence({ ...evidence, candidates }, { preserveExplanations: true })
  const selected = entry ? compactDictionaryEvidence({ ...emptyDictionary(),
    candidates: [{ word: back, via: 'translation', candidateSource: 'wiktionary-translations' }],
    targetGroups: [{ candidate: back, entries: [entry] }] }) : []
  const cards = [...other.filter(c => c.dictionaryRole === 'source'), ...selected.map(c => {
    const { candidateSource: _candidateSource, ...card } = c
    return { ...card, question: entry?.source === 'cedict' && entry.lang === 'zh'
      ? `译词「${back}」的常用义项（英文释义，CC-CEDICT）` : `译词「${back}」的常用义项` }
  }), ...other.filter(c => c.dictionaryRole === 'target')].map((c, i) => ({ ...c, id: `d${i + 1}` }))
  return { cards, selectedBackHit: selected.length > 0, candidates }
}

export async function experimentalTwoRound(config: ModelConfig, word: string, source: Lang, target: Lang,
  citations: RetrievedCitation[], client: ZhihuClient, record: (round: ExperimentRound) => void | Promise<void> = () => {}, request = complete,
  options: { selectBackFirst?: boolean; fallbacks?: ModelConfig[]; query?: typeof lookupForForge; queryBack?: typeof lookup } = {}) {
  const enabled = options.selectBackFirst ?? process.env.DICTIONARY_SELECT_BACK_FIRST === 'true'
  // Off: identical existing inputs, queries, sampling and result shape.
  if (!enabled) return twoRound(config, word, source, target, citations, client, record, request, { fallbacks: options.fallbacks })
  const chain = [config, ...(options.fallbacks ?? [])]
  if (chain.some(c => c.provider === 'zhida')) throw Error('本实验不允许知乎直答降级')
  let evidence: DictEvidence
  try { evidence = await (options.query ?? lookupForForge)(word, source, target) } catch { evidence = emptyDictionary() }
  const messages = selectionMessages(word, source, target, citations, evidence)
  const guardedRequest: typeof complete = async (...args) => {
    try { return await request(...args) } catch (error) {
      if (error instanceof ZhihuError && error.limited) throw error
      if (error instanceof Error && /HTTP (?:401|402|403|429)\b|insufficient.?quota|invalid.?api.?key/i.test(error.message))
        throw new ZhihuError('模型额度或鉴权错误；实验立即停止', true)
      throw error
    }
  }
  let back: string | undefined, selectedModel: string | undefined, failure: unknown
  for (const actual of chain) {
    let current = messages
    for (let attempt = 1; attempt <= 2; attempt++) {
      const sampling = roundSampling().analysis, started = performance.now()
      let content: string
      try { content = await guardedRequest({ ...actual, sampling }, current, client) }
      catch (error) {
        await record({ stage: 'select-back', attempt, provider: actual.provider, model: actual.model, sampling, messages: current,
          elapsedMs: Math.round(performance.now() - started), error: error instanceof Error ? error.message : '调用失败' })
        if (error instanceof ZhihuError && error.limited) throw error
        failure = error; break
      }
      await record({ stage: 'select-back', attempt, provider: actual.provider, model: actual.model, sampling, messages: current,
        elapsedMs: Math.round(performance.now() - started), content })
      try { back = validateSelectedBack(content); selectedModel = actual.model; break }
      catch (error) {
        failure = error
        if (!(error instanceof SelectionFormatError) || attempt === 2) break
        current = [...messages, { role: 'user', content: `${error.message}。请只输出含 back 的完整 JSON。这是唯一一次格式重试。` }]
      }
    }
    if (back !== undefined) break
  }
  if (back === undefined) throw failure
  let entry: DictEntry | null
  try { entry = await (options.queryBack ?? lookup)(back, target) } catch { entry = null }
  const prepared = selectedBackCards(evidence, back, entry)
  const supplied = [...citations.filter(c => !isDictionaryCitation(c)), ...prepared.cards]
  const result = await twoRound(config, word, source, target, supplied, client, record, guardedRequest, { fallbacks: options.fallbacks, fixedBack: back })
  return { ...result, selection: { back, model: selectedModel, ...prepared } }
}
