import { useId, useState } from 'react'
import type { SilverBar } from '../types'
import { dictionaryEntries, isVisibleLayer, layerSources, sourceNames, type EvidenceLayer } from '../lib/layer-sources'

export default function LayerSources({ layer, bar, onReference }: {
  layer: EvidenceLayer; bar: SilverBar; onReference: (id: string) => void
}) {
  const tooltip = useId()
  const [open, setOpen] = useState(false)
  if (!isVisibleLayer(layer)) return null
  const entries = dictionaryEntries(layer, bar)
  const ids = [...new Set(layer.cite)].filter(id => bar.citations.some(row => row.id === id))
  return <div className="layer-sources">
    {layerSources(layer, bar).map(source => source === 'model'
      ? <span key={source} className="supplement-note" data-open={open}>
          <button type="button" className="evidence-tag" aria-describedby={tooltip} aria-expanded={open}
            onClick={() => setOpen(value => !value)} onBlur={() => setOpen(false)}
            onKeyDown={event => { if (event.key === 'Escape') setOpen(false) }}>大模型</button>
          <span id={tooltip} role="tooltip">由大模型分析得出，欢迎质疑</span>
        </span>
      : source === 'dict' && entries.length ? <details key={source} className="dictionary-evidence">
          <summary className="evidence-tag">词典</summary>
          <div className="dictionary-entries notranslate" translate="no">{entries.map((entry, i) => <div key={entry.id + i}>
            <blockquote>{entry.text}</blockquote>
            <p>{entry.url ? <a href={entry.url} target="_blank" rel="noreferrer">{entry.source}</a> : entry.source}
              {entry.licenseUrl && <> · <a href={entry.licenseUrl} target="_blank" rel="noreferrer">许可说明</a></>}</p>
          </div>)}</div>
        </details>
      : <span key={source} className="evidence-tag">{sourceNames[source]}</span>)}
    {ids.length > 0 && <sup className="layer-reference-numbers">{ids.map(id => <button type="button" key={id}
      onClick={() => onReference(id)} aria-label={'查看引用 ' + (bar.citations.findIndex(row => row.id === id) + 1)}>
      <span>{`[${bar.citations.findIndex(row => row.id === id) + 1}]`}</span></button>)}</sup>}
  </div>
}
