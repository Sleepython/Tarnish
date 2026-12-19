import type { DictEvidence, DictEntry } from './dictionary.js'
import { isDictionaryCitation, type Lang, type RetrievedCitation } from './types.js'
import { ZhihuError } from '../zhihu/client.js'
import { boundedDictionaryText, proseEtymology, characterEtymology, dictionaryExplanations, uncommonSense, specialistSense } from './dictionary-text.js'

const take = boundedDictionaryText
const size = (text: string) => Array.from(text).length
const licenseUrl = 'https://creativecommons.org/licenses/by-sa/4.0/'
export const emptyDictionary = (): DictEvidence => ({ source: [], characters: [], targets: [], candidates: [], citations: [], candidateMode: 'unsupported' })
const name = (entry: DictEntry) => entry.source === 'cedict' ? 'CC-CEDICT' : 'Wiktionary'

// At most two source cards (senses + etymology including characters), and
// one target-sense card for each of three candidates. Raw stage-1 IDs are not reused.
export function compactDictionaryEvidence(evidence: DictEvidence, options: { preserveExplanations?: boolean } = {}): RetrievedCitation[] {
  const rows: RetrievedCitation[] = []
  function add(entries: DictEntry[], question: string, text: string, dictionaryRole: 'source' | 'target', candidateSource?: RetrievedCitation['candidateSource']) {
    if (!text.trim() || !entries.length) return
    const context = take(text, 200)
    if (!context) return
    const dictionarySources = [...new Map(entries.map(e => [e.url, { name: name(e), url: e.url, license: 'CC BY-SA 4.0', licenseUrl }])).values()]
    rows.push({ id: `d${rows.length + 1}`, source: 'dictionary', type: 'dictionary', author: [...new Set(entries.map(name))].join(' / '),
      question, context, excerpt: take(context, 100), url: entries[0].url, keywords: [...new Set(entries.map(e => e.word))], votes: null,
      license: 'CC BY-SA 4.0', licenseUrl, attribution: [...new Set(entries.map(e => e.source === 'cedict' ? 'CC-CEDICT contributors / MDBG' : 'Wiktionary contributors · Kaikki / Wiktextract'))].join('；'),
      dictionaryRole, ...(candidateSource ? { candidateSource } : {}), dictionarySources })
  }
  const sense = evidence.source.find(e => e.senses.length)
  if (sense) add([sense], `原词「${sense.word}」的释义（说明原词，不是译词）`, sense.senses.join('；'), 'source')
  const origins: DictEntry[] = [], lines: string[] = []
  const append = (entry: DictEntry, label: string, text: string) => {
    const remaining = 200 - size(lines.join('\n')) - (lines.length ? 1 : 0) - size(label)
    const whole = take(text, Math.max(0, remaining))
    if (whole) { lines.push(label + whole); origins.push(entry) }
  }
  // All character first senses precede glyph explanations; a first sense is not
  // silently asserted to be a proven historical original meaning.
  const characters = [...new Map(evidence.characters.map(e => [e.url, e])).values()]
  if (options.preserveExplanations) {
    // Priority: verbatim dictionary explanation > structure > modern first sense.
    // Explanations are atomic spans; never truncate a semantic statement halfway.
    for (const entry of characters) for (const explanation of dictionaryExplanations(entry.etymology)) {
      const line = `${entry.word} 词典说明：${explanation}`
      if (size([...lines, line].join('\n')) <= 200) { lines.push(line); origins.push(entry) }
    }
    for (const entry of evidence.source) if (proseEtymology(entry.etymology)) append(entry, `整词「${entry.word}」词典说明：`, proseEtymology(entry.etymology))
    for (const entry of characters) if (proseEtymology(entry.etymology)) append(entry, '', characterEtymology(entry.word, entry.etymology))
  }
  let modernHeading = false
  for (const entry of characters) if (entry.senses[0]) {
    const before = lines.length
    append(entry, `${modernHeading ? '' : '单字现代义项（词典第一条，不等于本义）：\n'}${entry.word}：`, entry.senses[0])
    if (lines.length > before) modernHeading = true
  }
  if (!options.preserveExplanations) {
    for (const entry of evidence.source) if (proseEtymology(entry.etymology)) append(entry, `整词「${entry.word}」词源：`, proseEtymology(entry.etymology))
    for (const entry of characters) if (proseEtymology(entry.etymology)) append(entry, '', characterEtymology(entry.word, entry.etymology))
  }
  if (lines.length) add(origins, characters.length ? '原词的单字现代义项与造字/词源（不是译词义项；单字不等于整词）'
    : `原词「${evidence.source[0]?.word || origins[0].word}」的词源（说明原词，不是译词）`, lines.join('\n'), 'source')
  for (const candidate of evidence.candidates.slice(0, 3)) {
    const targets = evidence.targetGroups?.find(g => g.candidate === candidate.word)?.entries
      ?? evidence.targets.filter(e => e.word.toLowerCase() === candidate.word.toLowerCase())
    const common = (entry: DictEntry) => (entry.commonSenses ?? entry.senses.filter(s => {
      const tags = s.match(/^\[([^\]]*)\]/)?.[1].split(',') || []
      return !uncommonSense(tags) && !specialistSense(tags)
    })).slice(0, 3)
    const target = targets.find(e => common(e).length)
    const names = { en: '英语', zh: '中文', ja: '日语', it: '意大利语', yue: '粤语', other: '目标语言' }
    if (target) add([target], target.lang === 'zh' && target.source === 'cedict'
      ? `候选译词「${candidate.word}」的英文释义（CC-CEDICT）`
      : `候选译词「${candidate.word}」的${names[target.lang]}常用义项`, common(target).join('；'), 'target', candidate.candidateSource)
  }
  return rows
}

// Used by both prompt formatting and ID validation: no omitted card can be cited.
export function firstRoundCitations(citations: RetrievedCitation[]): RetrievedCitation[] {
  const zhihu = citations.filter(row => !isDictionaryCitation(row))
  const available = [...new Map(citations.filter(isDictionaryCitation).filter(row => /^d\d+$/.test(row.id)).map(row => [row.id, row])).values()]
  const sources = available.filter(row => row.dictionaryRole !== 'target').slice(0, 2)
  const targets = [...new Map(available.filter(row => row.dictionaryRole === 'target').map(row => [row.question, row])).values()].slice(0, 3)
  const dictionary = [...sources, ...targets].slice(0, 6)
    .map(row => ({ ...row, context: take(row.context, 200), excerpt: take(row.context, 100) }))
    .filter(row => row.context)
  return [...zhihu, ...dictionary]
}

export async function collectForgeEvidence(word: string, source: Lang, target: Lang,
  search: () => Promise<RetrievedCitation[]>, dictionaryLookup = async (...args: Parameters<typeof import('./dictionary.js').lookupForForge>) => (await import('./dictionary.js')).lookupForForge(...args)) {
  const [zhihu, dictionary] = await Promise.all([
    Promise.resolve().then(search).catch(error => {
      // Existing account-limit policy must still stop generation immediately.
      if (error instanceof ZhihuError && error.limited) throw error
      console.warn('知乎检索不可用，继续使用其他依据'); return []
    }),
    Promise.resolve().then(() => dictionaryLookup(word, source, target)).catch(() => {
      console.warn('离线词典不可用，继续使用知乎摘录'); return emptyDictionary()
    }),
  ])
  return { dictionary, citations: firstRoundCitations([...zhihu, ...compactDictionaryEvidence(dictionary)]) }
}
