import type { RetrievedCitation } from './types.js'
import { isDictionaryCitation } from './types.js'

export interface DroppedDictCite {
  layer: number; id: string
  reason: 'missing-quote' | 'invalid-quote' | 'too-short' | 'not-substring' | 'unknown-card'
}
// Only lexical containment, not a claim that the quote entails the layer meaning.
// Called on fresh first-round output, never on saved bars or historical caches.
export function checkDictionaryQuotes<T extends { cite: string[]; dict_quotes?: unknown }>(layers: T[], cards: RetrievedCitation[]) {
  const known = new Map(cards.filter(isDictionaryCitation).map(c => [c.id, c.context]))
  const droppedDictCites: DroppedDictCite[] = []
  const lost = layers.map((layer, index) => {
    if (!layer || !Array.isArray(layer.cite)) return layer // Schema handles unrelated format errors.
    const raw = layer.dict_quotes
    const quotes = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
    const accepted: Record<string, string> = Object.create(null)
    const cite = layer.cite.filter(id => {
      if (typeof id !== 'string' || !id.startsWith('d')) return true
      const context = known.get(id), value = Object.hasOwn(quotes, id) ? quotes[id] : undefined
      const quote = typeof value === 'string' ? value.trim() : ''
      const reason = context === undefined ? 'unknown-card' : value === undefined ? 'missing-quote'
        : typeof value !== 'string' ? 'invalid-quote' : Array.from(quote).length < 6 ? 'too-short'
        : !context.trim().includes(quote) ? 'not-substring' : undefined
      if (reason) {
        if (!droppedDictCites.some(r => r.layer === index && r.id === id)) droppedDictCites.push({ layer: index, id, reason })
        return false
      }
      accepted[id] = quote; return true
    })
    const { dict_quotes: _raw, ...rest } = layer
    return { ...rest, cite, ...(Object.keys(accepted).length ? { dict_quotes: accepted } : {}) } as T
  })
  return { lost, droppedDictCites }
}
