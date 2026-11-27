import type { SilverBar } from '../types'

export type EvidenceLayer = { cite: string[]; hidden?: boolean }
export type LayerSource = 'zhihu' | 'dict' | 'model'
export const sourceNames: Record<LayerSource, string> = { zhihu: '知乎', dict: '词典', model: '大模型' }
export const isVisibleLayer = (layer: EvidenceLayer) => layer.hidden !== true

export function layerSources(layer: EvidenceLayer, bar: Pick<SilverBar, 'citations'>): LayerSource[] {
  if (!isVisibleLayer(layer)) return []
  const sources: LayerSource[] = []
  if (layer.cite.some(id => bar.citations.some(row => row.id === id))) sources.push('zhihu')
  if (layer.cite.some(id => id.startsWith('dict:'))) sources.push('dict')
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

// 只在前端读取未来的可选字段，不改变 API 类型、服务端 schema 或已有数据。
// 接受带 id 的数组或以引用 id 为键的对象；未识别的字段不作为词典证据展示。
export function dictionaryEntries(layer: EvidenceLayer, bar: SilverBar) {
  const evidence: unknown = (bar as SilverBar & { dictionaryEvidence?: unknown }).dictionaryEvidence
  const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
  const rows: unknown[] = Array.isArray(evidence) ? evidence : record(evidence)
    ? Object.entries(evidence).map(([id, entry]) => record(entry) ? { ...entry, id } : null) : []
  return rows.filter(record).filter(row => typeof row.id === 'string' && layer.cite.includes(row.id) && row.id.startsWith('dict:'))
    .flatMap(row => {
      const text = row.text ?? row.original ?? row.excerpt
      if (typeof text !== 'string' || !text.trim() || typeof row.source !== 'string') return []
      return [{ id: row.id as string, text, source: row.source, url: safeEvidenceUrl(row.url), licenseUrl: safeEvidenceUrl(row.licenseUrl) }]
    })
}
