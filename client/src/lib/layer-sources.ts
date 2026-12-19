import type { SilverBar, Citation } from '../types'

export type EvidenceLayer = { cite: string[]; hidden?: boolean; dict_quotes?: Record<string, string> }
export type LayerSource = 'zhihu' | 'dict' | 'model'
export const sourceNames: Record<LayerSource, string> = { zhihu: '知乎', dict: '词典', model: '大模型' }
export const isVisibleLayer = (layer: EvidenceLayer) => layer.hidden !== true
export const isDictionaryCitation = (row: Pick<Citation, 'source' | 'type'>) => row.source === 'dictionary' || row.type === 'dictionary'
export const citationTypeLabel = (row: Pick<Citation, 'source' | 'type'>) => isDictionaryCitation(row) ? '词典' : row.type === 'Article' ? '文章' : '回答'

export function layerSources(layer: EvidenceLayer, bar: Pick<SilverBar, 'citations'>): LayerSource[] {
  if (!isVisibleLayer(layer)) return []
  const sources: LayerSource[] = []
  if (layer.cite.some(id => bar.citations.some(row => row.id === id && !isDictionaryCitation(row)))) sources.push('zhihu')
  if (layer.cite.some(id => id.startsWith('dict:') || bar.citations.some(row => row.id === id && isDictionaryCitation(row)))) sources.push('dict')
  return sources.length ? sources : ['model']
}

export function magicLayerIndex(bar: SilverBar): number | undefined {
  const valid = (index: unknown): index is number => Number.isInteger(index) && Number(index) >= 0
    && Number(index) < bar.lost.length && isVisibleLayer(bar.lost[Number(index)])
  if (valid(bar.selected_lost)) return bar.selected_lost
  if (valid(bar.chosen_lost)) return bar.chosen_lost
  const first = bar.lost.findIndex(isVisibleLayer)
  return first < 0 ? undefined : first
}

export function safeEvidenceUrl(value: unknown) {
  if (typeof value !== 'string') return undefined
  try { const url = new URL(value); return /^https?:$/.test(url.protocol) ? url.href : undefined } catch { return undefined }
}

// New dictionary citations plus compatibility with the earlier optional evidence format.
export function dictionaryEntries(layer: EvidenceLayer, bar: SilverBar) {
  const evidence: unknown = (bar as SilverBar & { dictionaryEvidence?: unknown }).dictionaryEvidence
  const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
  const rows: unknown[] = Array.isArray(evidence) ? evidence : record(evidence)
    ? Object.entries(evidence).map(([id, entry]) => record(entry) ? { ...entry, id } : null) : []
  const current = bar.citations.filter(row => layer.cite.includes(row.id) && isDictionaryCitation(row)).flatMap(row => {
    const sources = row.dictionarySources?.length ? row.dictionarySources : [{ name: row.author, url: row.url, licenseUrl: row.licenseUrl }]
    return sources.map(source => ({ id: row.id, text: layer.dict_quotes?.[row.id] || row.excerpt, source: source.name, url: safeEvidenceUrl(source.url), licenseUrl: safeEvidenceUrl(source.licenseUrl) }))
  })
  const legacy = rows.filter(record).filter(row => typeof row.id === 'string' && layer.cite.includes(row.id) && row.id.startsWith('dict:'))
    .flatMap(row => {
      const text = row.text ?? row.original ?? row.excerpt
      if (typeof text !== 'string' || !text.trim() || typeof row.source !== 'string') return []
      return [{ id: row.id as string, text, source: row.source, url: safeEvidenceUrl(row.url), licenseUrl: safeEvidenceUrl(row.licenseUrl) }]
    })
  return [...current, ...legacy]
}
