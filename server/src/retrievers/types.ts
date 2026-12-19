import { z } from 'zod'
import { keywordWindows } from './keyword-window.js'

export type Lang = 'zh' | 'en' | 'yue' | 'ja' | 'it' | 'other'
export const authorSchema = z.string().nullish().transform(name => {
  const author = name?.trim()
  return !author || ['接口未提供作者名', '接口未提供答主名'].includes(author) ? '知乎用户' : author
})
export const excerptSchema = z.object({
  id: z.string().min(1), author: authorSchema, question: z.string().min(1),
  url: z.url({ protocol: /^https?$/ }), excerpt: z.string().min(1),
  keywords: z.array(z.string()),
  type: z.enum(['Answer', 'Article', 'dictionary']),
  votes: z.number().int().nonnegative().nullable(),
})
export function citationText(text: string, keyword = '') {
  return keywordWindows(text, keyword)
}
export type Excerpt = z.infer<typeof excerptSchema>
export type Citation = Excerpt & {
  source: 'zhihu_search' | 'knowledge' | 'local' | 'dictionary'
  voteUpCount?: number
  license?: string; licenseUrl?: string; attribution?: string
  dictionaryRole?: 'source' | 'target'
  candidateSource?: 'gloss' | 'wiktionary-translations' | 'wiktionary-reverse' | 'cedict-reverse'
  dictionarySources?: { name: string; url: string; license: string; licenseUrl: string }[]
}
export const isDictionaryCitation = (row: Pick<Citation, 'source' | 'type'>) => row.source === 'dictionary' || row.type === 'dictionary'
export interface Retriever {
  search(word: string, sourceLang: Lang, targetLang: Lang): Promise<RetrievedCitation[]>
}
export type RetrievedCitation = Citation & { context: string }
export function displayCitation({ context, ...citation }: RetrievedCitation): Citation { return citation }
