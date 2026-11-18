import { ZhihuClient } from '../zhihu/client.js'
import { readCorpus } from './local.js'
import type { RetrievedCitation } from './types.js'

// 只识别已公布的 Content 字符串数组。未知字段记录名称和类型，等待实测确认。
function inspect(value: unknown, chunks: string[], fields: Set<string>, path = 'Data', depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) return
  if (Array.isArray(value)) {
    for (const row of value) inspect(row, chunks, fields, path + '[]', depth + 1)
    return
  }
  for (const [key, child] of Object.entries(value)) {
    if (!/^[A-Za-z_][A-Za-z_0-9]{0,48}$/.test(key)) continue
    const name = path + '.' + key
    fields.add(name + ' ' + (Array.isArray(child) ? 'array' : typeof child))
    if (key === 'Content' && Array.isArray(child)) {
      chunks.push(...child.filter((c): c is string => typeof c === 'string'))
    } else inspect(child, chunks, fields, name, depth + 1)
  }
}

export class KnowledgeRetriever {
  constructor(private client: ZhihuClient, private kbId: string) {}
  async search(word: string): Promise<RetrievedCitation[]> {
    const data = await this.client.knowledge(word, this.kbId)
    const chunks: string[] = []
    const fields = new Set<string>()
    inspect(data, chunks, fields)
    console.error('RAG 字段（仅结构）', [...fields].join(', '), '文本片段数', chunks.length)
    // 只有能回指已核对摘录的片段才能作为引用。
    return (await readCorpus()).filter(row => chunks.some(c => c.trim() === row.context || c.trim() === row.excerpt))
      .map(row => ({ ...row, source: 'knowledge' }))
  }
}
