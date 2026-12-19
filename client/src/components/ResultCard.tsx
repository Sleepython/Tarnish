import type { ReactNode } from 'react'
import type { SilverBar } from '../types'
import CitationList from './CitationList'
import EngraverMark from './EngraverMark'
import LayerSources from './LayerSources'
import { isVisibleLayer, magicLayerIndex, citationTypeLabel, isDictionaryCitation } from '../lib/layer-sources'
import type {ProgressState} from '../lib/forge-progress'

function MagicCard({magic,usageScenario,id}:{magic:string;usageScenario?:string;id?:string}) {
  return <div className="spell-card reveal" id={id} tabIndex={id?-1:undefined}>
    <div className="spell-copy"><p className="eyebrow">翻译失去的，银条留下</p>
      <section className="magic"><h2>魔法效果</h2><p>{magic}</p></section>
      {usageScenario?.trim()&&<section className="usage-scenario"><h3>使用场景</h3><p>{usageScenario}</p></section>}
    </div><EngraverMark variant="magic"/>
  </div>
}

// SSE preview contains only display text; no invented IDs, sources or votes.
export function ResultPreview({progress}:{progress:ProgressState}) {
  return <article className="result result-preview" aria-label="正在刻入的结果" aria-busy="true">
    {progress.magic&&<MagicCard id="forge-preview-magic" magic={progress.magic} usageScenario={progress.usageScenario}/>}
    <section className="reveal meanings" id="forge-preview-analysis" tabIndex={-1}><div className="section-heading"><h2>丢失的意义</h2><span>翻译之间的余韵</span></div>
      <ol className="layers">{progress.lost?.map((layer,i)=><li key={i}>
        <div className="layer-heading"><span className="layer-number" aria-hidden="true">{String(i+1).padStart(2,'0')}</span></div>
        <p className="layer-meaning"><span>{layer.meaning}</span></p>
      </li>)}</ol>
    </section>
  </article>
}

export default function ResultCard({ bar, community }: { bar: SilverBar; community?: ReactNode }) {
  const used = new Set(bar.lost.filter(isVisibleLayer).flatMap(layer => layer.cite))
  const byId = new Map(bar.citations.map(row => [row.id, row]))
  const displayed = new Map<string, string>()
  const referenceTargets = new Map<string, string>()
  const chosen = bar.selected_lost !== undefined || typeof bar.chosen_lost === 'number' ? magicLayerIndex(bar) : undefined
  const referenceId = (id: string, layer?: number) => `citation-${bar.id}-${id}${layer === undefined ? '' : '-' + layer}`
  const showReference = (id: string, layer: number) => {
    const node = document.getElementById(referenceTargets.get(`${layer}:${id}`) || referenceId(id))
    if (node instanceof HTMLDetailsElement) node.open = true
    node?.scrollIntoView({ block: 'nearest' })
    node?.focus({ preventScroll: true })
  }
  return <article className="result" aria-label={bar.front + ' 的刻银结果'}>
    <MagicCard magic={bar.magic} usageScenario={bar.usageScenario}/>
    {community}
    <section className="reveal meanings"><div className="section-heading"><h2>丢失的意义</h2><span>翻译之间的余韵</span></div>
      {bar.confidence === 'low' && <p className="notice">成色存疑，欢迎质疑</p>}
      <ol className="layers">{bar.lost.map((layer, i) => isVisibleLayer(layer) && <li key={i} data-chosen={chosen === i}>
        <div className="layer-heading"><span className="layer-number" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
          {chosen === i && <span className="chosen-mark">✦ 魔法来源</span>}</div>
        <p className="layer-meaning">{layer.meaning}</p>
        <LayerSources layer={layer} bar={bar} onReference={id => showReference(id, i)} />
        {[...new Set(layer.cite)].map(id => {
          const row = byId.get(id)
          if (!row) return null
          const excerpt = isDictionaryCitation(row) ? layer.dict_quotes?.[id] || row.excerpt : row.excerpt
          const displayKey = isDictionaryCitation(row) ? id + ':' + excerpt : id
          const repeated = displayed.has(displayKey)
          const target = displayed.get(displayKey) || referenceId(id, isDictionaryCitation(row) ? i : undefined)
          displayed.set(displayKey, target)
          referenceTargets.set(`${i}:${id}`, target)
          const label = <><span translate="no" className="notranslate">{row.author}</span><span>{' · ' + citationTypeLabel(row)}</span></>
          return repeated ? <a className="source-label repeated-source" key={id} href={row.url} target="_blank" rel="noreferrer">{label}<span> ↗</span></a>
            : <details className="layer-citation" key={id} id={target} tabIndex={-1}>
              <summary><span className="excerpt-preview notranslate" translate="no">{excerpt}</span><span className="source-label">{label}<span className="expand-label">展开摘录</span></span></summary>
              <blockquote><p translate="no" className="notranslate">{excerpt}</p><a href={row.url} target="_blank" rel="noreferrer" translate="no" className="notranslate">{row.question} ↗</a></blockquote>
            </details>
        })}
      </li>)}</ol>
    </section>
    <CitationList rows={bar.citations} used={used} />
  </article>
}
