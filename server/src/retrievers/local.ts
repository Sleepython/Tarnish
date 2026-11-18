import { readFile } from 'node:fs/promises'
import { citationText, excerptSchema, type RetrievedCitation } from './types.js'
import { z } from 'zod'

export async function readCorpus() {
  const url = new URL('../../data/corpus.json', import.meta.url)
  const rows = excerptSchema.extend({ context: z.string().optional() }).array().parse(JSON.parse(await readFile(url, 'utf8')))
  return rows.map(row => ({ ...row, ...citationText(row.context || row.excerpt) }))
}

export class LocalRetriever {
  async search(word: string): Promise<RetrievedCitation[]> {
    const term = word.toLowerCase()
    const matches = (s: string) => s.toLowerCase().includes(term)
    return (await readCorpus()).map(row => ({
      row, score: 4 * Number(row.keywords.some(matches)) + 2 * Number(matches(row.question)) + Number(matches(row.excerpt)),
    })).filter(hit => hit.score > 0).sort((a, b) => b.score - a.score)
      .slice(0, 5).map(({ row }) => ({ ...row, source: 'local' }))
  }
}
