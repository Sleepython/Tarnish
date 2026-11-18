import { z } from 'zod'
import { authorSchema, citationText, type RetrievedCitation } from './types.js'
import { ZhihuClient } from '../zhihu/client.js'

const itemSchema = z.object({
  ContentType: z.string(), ContentID: z.string().min(1), Title: z.string().min(1),
  AuthorName: authorSchema, Url: z.url({ protocol: /^https?$/ }),
  ContentText: z.string().min(1), VoteUpCount: z.number(), RankingScore: z.number(),
})

export class ZhihuSearchRetriever {
  constructor(private client: ZhihuClient) {}
  async query(word: string, suffix: string) {
    const data = await this.client.search(word + ' ' + suffix)
    return mapZhihuSearch(data, word)
  }
}

// 离线验收可用已保存的接口响应，映射与线上检索保持一致。
export function mapZhihuSearch(data: unknown, word: string) {
  const { Items } = z.object({ Items: z.array(z.unknown()) }).parse(data)
  const hits: { citation: RetrievedCitation, score: number }[] = []
  for (const row of Items) {
    const parsed = itemSchema.safeParse(row)
    if (!parsed.success) continue
    const item = parsed.data
    const type = item.ContentType
    if (type !== 'Answer' && type !== 'Article') continue
    hits.push({ score: item.RankingScore + (type === 'Answer' ? 0.01 : 0), citation: {
      id: item.ContentID, author: item.AuthorName, question: item.Title, url: item.Url,
      type, votes: item.VoteUpCount,
      ...citationText(item.ContentText.replace(/<\/?em>/gi, ''), word),
      voteUpCount: item.VoteUpCount, keywords: [word], source: 'zhihu_search',
    } })
  }
  return hits
}
