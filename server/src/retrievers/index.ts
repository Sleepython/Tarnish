import { ZhihuClient, ZhihuError } from '../zhihu/client.js'
import { ZhihuSearchRetriever } from './zhihuSearch.js'
import { KnowledgeRetriever } from './knowledge.js'
import { LocalRetriever } from './local.js'
import type { RetrievedCitation, Lang, Retriever } from './types.js'

let searches:Promise<unknown>=Promise.resolve()

export class CombinedRetriever implements Retriever {
  constructor(private client?: ZhihuClient, private kbId?: string) {}
  async search(word: string, _sourceLang: Lang = 'zh', targetLang: Lang = 'en', stopOnLimit = false) {
    if(!this.client)return this.searchSerial(word,targetLang,stopOnLimit)
    const task=searches.then(()=>this.searchSerial(word,targetLang,stopOnLimit))
    searches=task.catch(()=>{})
    return task
  }
  private async searchSerial(word:string,targetLang:Lang,stopOnLimit:boolean) {
    const citations: RetrievedCitation[] = []
    function append(rows: RetrievedCitation[]) {
      for (const row of rows) {
        if (citations.length === 5) break
        if (!citations.some(c => c.id === row.id || c.url === row.url)) citations.push(row)
      }
    }
    if (this.client) {
      const search = new ZhihuSearchRetriever(this.client)
      const hits: Awaited<ReturnType<typeof search.query>> = []
      let limited = false
      try {
        const language = { zh: '中文', en: '英语', yue: '粤语', ja: '日语', it: '意大利语', other: '' }[targetLang]
        const suffixes = ['翻译', language, '无法翻译', '什么意思'].filter(Boolean)
        // Restore the baseline's early stop; serialize across forge requests too.
        for (const suffix of suffixes.slice(0,3)) {
          hits.push(...await search.query(word,suffix))
          hits.sort((a, b) => b.score - a.score)
          citations.length = 0
          append(hits.map(hit => hit.citation))
          if (citations.length === 5) break
        }
      } catch (error) {
        limited = error instanceof ZhihuError && error.limited
        if (limited && stopOnLimit) throw error
        console.error(error instanceof ZhihuError ? error.message : '知乎搜索失败，继续降级')
      }
      if (!limited && citations.length < 3 && this.kbId) {
        try { append(await new KnowledgeRetriever(this.client, this.kbId).search(word)) }
        catch (error) {
          if (stopOnLimit && error instanceof ZhihuError && error.limited) throw error
          console.error(error instanceof ZhihuError ? error.message : '知识库检索失败')
        }
      }
    }
    if (citations.length < 3) append(await new LocalRetriever().search(word))
    return citations
  }
}
