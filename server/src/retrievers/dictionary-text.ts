// Keep complete dictionary clauses; never manufacture an ellipsis or half sentence.
export function boundedDictionaryText(text: string, limit: number): string {
  const cleanEnd = (value: string) => value.trim().replace(/[;；]+$/u, '').trimEnd()
  const value = cleanEnd(text)
  if (Array.from(value).length <= limit) return value
  const chars = Array.from(value)
  const stack: string[] = []
  const pairs: Record<string, string> = { '(': ')', '（': '）', '[': ']', '“': '”', '「': '」', '«': '»' }
  let end = 0
  for (let i = 0; i < chars.length && i < limit; i++) {
    const char = chars[i]
    if (pairs[char]) stack.push(pairs[char])
    else if (stack.at(-1) === char) stack.pop()
    else if (char === '"') { if (stack.at(-1) === '"') stack.pop(); else stack.push('"') }
    if (stack.length) continue
    if (/[；;。！？!?]/u.test(char)) end = i + 1
    if (char === '.' && (!chars[i + 1] || /\s/u.test(chars[i + 1]))) {
      const tail = chars.slice(0, i + 1).join('')
      // Known dictionary abbreviations are not sentence ends.
      if (!/\b(?:e\.g|i\.e|etc|cf|ca|vs|Mr|Mrs|Dr|St|Budd)\.$/i.test(tail)) end = i + 1
    }
  }
  return cleanEnd(chars.slice(0, end).join(''))
}

export function proseEtymology(text = ''): string {
  const lines = text.split(/\r?\n/).filter(line => !/^\s*Simplified (?:from|form of)\b/i.test(line))
  if (lines[0]?.trim() === 'Etymology tree') {
    const first = lines.findIndex(line => /^(?:From|Borrowed|Derived|Coined|Compound|Uncertain|Unknown|Of |Ultimately|Possibly|Probably)\b/.test(line))
    return first < 0 ? '' : lines.slice(first).join('\n').trim()
  }
  return lines.join('\n').trim()
}

// Translate only explicit structure/quoted component glosses, never infer a
// component's meaning from its modern form or combine characters into word imagery.
const componentGlosses: Record<string, string> = {
  speech: '言语', rain: '雨', sun: '太阳', day: '日', 'sun; day': '太阳；日',
  water: '水', woman: '女子', blow: '吹气', fire: '火', moon: '月亮',
  'kneeling person': '跪坐的人', 'both hands': '双手', 'to separate': '分开', knife: '刀',
}
const explicitGloss = (gloss: string) => componentGlosses[gloss] ?? `原文：${gloss}`
// Extract contiguous original spans, never translate or reconstruct semantic prose.
export function dictionaryExplanations(raw = ''): string[] {
  const firstSentence = (text: string) => {
    const stack: string[] = [], pairs: Record<string, string> = { '(': ')', '“': '”', '[': ']' }
    for (let i = 0; i < text.length; i++) {
      const c = text[i]
      if (pairs[c]) stack.push(pairs[c])
      else if (stack.at(-1) === c) stack.pop()
      if (!stack.length && c === '.' && (!text[i + 1] || /\s/.test(text[i + 1]))) return text.slice(0, i + 1)
    }
    return text.trim()
  }
  const output: string[] = []
  for (const line of proseEtymology(raw).split('\n')) {
    for (const match of line.matchAll(/[–—]\s+(.+)/gu)) output.push(firstSentence(match[1]))
    // Preserve the entry name and its quoted gloss together (e.g. space, gap).
    const derivation = line.match(/^(?:Variant form of|Exoactive of)\s+[^\n]+?\)/u)
    if (derivation) output.push(derivation[0])
    for (const match of line.matchAll(/(?:originally\s+)?meaning\s+[“"][^”"]+[”"]/gu)) output.push(match[0])
  }
  return [...new Set(output.filter(Boolean))]
}
export function characterEtymology(word: string, raw = ''): string {
  const text = proseEtymology(raw)
  if (!text) return ''
  const first = text.split('\n')[0]
  if (/^Phono-semantic compound\b/.test(first)) {
    const components = [...first.matchAll(/\b(semantic|phonetic)\s+(\p{Script=Han}+)(?:\s+\(“([^”]+)”\))?/gu)]
    const semantic = components.filter(m => m[1] === 'semantic'), phonetic = components.filter(m => m[1] === 'phonetic')
    if (semantic.length === 1 && phonetic.length === 1) {
      const combined = /and ideogrammic compound/i.test(first)
      const changed = text.match(/The phonetic component later changed to (\p{Script=Han}+)\./u)
      const s = semantic[0], p = phonetic[0]
      return `${word}：${combined ? '形声兼会意（词典原标注）' : '形声字'}${changed ? '（以下为词典所述早期字形）' : ''}，形旁 ${s[2]}（表义${s[3] ? '：' + explicitGloss(s[3]) : ''}）+ 声旁 ${p[2]}（表音）。`
        + (changed ? `词典注明声旁后来改为 ${changed[1]}。` : '')
    }
  }
  if (/^Ideogrammic compound\b/.test(first)) {
    const body = first.slice(first.indexOf(':') + 1).trim().split(/\s+[–—]\s+/u)[0].replace(/\.$/, '')
    const parts = body.split(/\s+\+\s+/u).map(part => part.match(/^(\p{Script=Han}+)\s+\(“([^”]+)”\)$/u))
    if (parts.length >= 2 && parts.every(Boolean)) {
      // All parts must explicitly have a gloss; partial parsing is not evidence.
      const summary = `${word}：会意字，` + parts.map(p => `${p![1]}（${explicitGloss(p![2])}）`).join(' + ') + '。'
      const extra = first.match(/In the seal script, an additional hand (\p{Script=Han}+) was added\./u)
      return summary + (extra ? `词典注明篆书另加 ${extra[1]}（手）。` : '')
    }
  }
  if (first === 'Pictogram (象形): rotation (originally a spiral).') return `${word}：象形字，旋转（原为螺旋形）。`
  const variant = first.match(/^Variant form of (\p{Script=Han}+).* with (\p{Script=Han}+) \(“([^”]+)”\) replaced by (\p{Script=Han}+) \(“([^”]+)”\)\.$/u)
  if (variant) return `${word}：${variant[1]} 的异体，原部件 ${variant[2]}（${explicitGloss(variant[3])}）改为 ${variant[4]}（${explicitGloss(variant[5])}）。`
  return `单字「${word}」造字/词源原文（未自动改写）：${text}`
}

export const uncommonSense = (tags: string[]) => tags.some(tag => /\b(?:archaic|obsolete|rare|dialectal|historical)\b/i.test(tag))
// Domain metadata only: words in the definition itself are never blacklisted.
export const specialistSense = (labels: string[]) => labels.some(label => /\b(?:mathematics|mathematical|maths?|algebra|geometry|calculus|statistics|law|legal|computing|computer[ -]science|programming|informatics|medicine|medical|anatomy|pathology|biology|biological|botany|zoology|genetics|chemistry|chemical|physics|linguistics|grammar|phonology|phonetics|morphology|syntax|semantics|sciences?|engineering|technology|electronics|electricity|economics|finance|accounting|astronomy|geology|mineralogy|paleontology|music|heraldry|nautical|military|architecture)\b/i.test(label))
