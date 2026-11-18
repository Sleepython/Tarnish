import type { SilverBar, ForgeInput } from './stores/types.js'
import type { Citation, Lang } from './retrievers/types.js'

const migrated = new Map<string, Lang>([['居場所', 'ja'], ['traduttore', 'it']])
export function sourceLanguage(word: string, lang: Lang): Lang {
  return lang === 'other' ? migrated.get(word) ?? lang : lang
}
export function sourceAliases({ word, sourceLang }: ForgeInput): Lang[] {
  const canonical = sourceLanguage(word, sourceLang)
  return migrated.get(word) === canonical ? [canonical, 'other'] : [canonical]
}
export function matchesInput(bar: SilverBar, input: ForgeInput) {
  return bar.front === input.word && sourceLanguage(bar.front, bar.frontLang) === sourceLanguage(input.word, input.sourceLang)
    && bar.backLang === input.targetLang
}
export function cleanAuthorText(text: string) {
  return text.replace(/[@＠]\s*接口未提供(?:作者|答主)名/g, '知乎用户')
    .replace(/接口未提供(?:作者|答主)名/g, '知乎用户')
    .replace(/[@＠]\s*知乎用户(?=\s|[，,。:：]|$)/g, '知乎用户')
}
export function cleanCitation<T extends Citation>(citation: T): T {
  return Object.fromEntries(Object.entries(citation).map(([key, value]) =>
    [key, typeof value === 'string' ? cleanAuthorText(value) : value])) as T
}
export function cleanAnswer(answer: string) {
  const fields = /\b(?:front|back|lost|meaning|magic|cost|answer|frontLang|backLang|provider|citations)\b/i
  const fieldAssignment = /\b(?:front|back|lost|meaning|magic|cost|answer|frontLang|backLang|provider|citations)\b["'`“”\s]*(?:字段|属性|应|须|必须|只|填|写|取|设|为|是|[=:：])/i
  const sentences = cleanAuthorText(answer).match(/[^。！？!?；;\n]+(?:[。！？!?；;]+[”’」』"]*|(?=\n)|$)|\n+/g) ?? []
  return sentences.filter(sentence => !/\b(?:confidence|cite|json)\b/i.test(sentence)
    && !fieldAssignment.test(sentence) && !(fields.test(sentence) && /字段|属性/.test(sentence)))
    .join('').replace(/\n{3,}/g, '\n\n').trim()
}
// 不改 ID、票数、魔法或引用 ID；读旧缓存时同样得到规范化的数据。
export function normalizeBar<T extends SilverBar>(bar: T): T {
  return { ...bar, frontLang: sourceLanguage(bar.front, bar.frontLang), answer: cleanAnswer(bar.answer),
    citations: bar.citations.map(cleanCitation) }
}
