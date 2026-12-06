import type { ReactNode } from 'react'
import type { SilverBar } from '../types'
import CitationList from './CitationList'
import KanshanPortrait from './KanshanPortrait'
import AskZhihu from './AskZhihu'
import LayerSources from './LayerSources'
import { isVisibleLayer, magicLayerIndex } from '../lib/layer-sources'

export default function ResultCard({ bar, community }: { bar: SilverBar; community?: ReactNode }) {
  const used = new Set(bar.lost.filter(isVisibleLayer).flatMap(layer => layer.cite))
  const byId = new Map(bar.citations.map(row => [row.id, row]))
  const displayed = new Set<string>()
  const chosen = bar.selected_lost !== undefined || typeof bar.chosen_lost === 'number' ? magicLayerIndex(bar) : undefined
  const referenceId = (id: string) => `citation-${bar.id}-${id}`
  const showReference = (id: string) => {
    const node = document.getElementById(referenceId(id))
    if (node instanceof HTMLDetailsElement) node.open = true
    node?.scrollIntoView({ block: 'nearest' })
    node?.focus({ preventScroll: true })
  }
  return <article className="result" aria-label={bar.front + ' 的刻银结果'}>
    <div className="spell-card reveal">
      <div className="spell-copy"><p className="eyebrow">翻译失去的，银条留下</p>
        <section className="magic"><h2>魔法效果</h2><p>{bar.magic}</p></section>
        {bar.usageScenario?.trim() && <section className="usage-scenario"><h3>使用场景</h3><p>{bar.usageScenario}</p></section>}
      </div><KanshanPortrait variant="magic" />
    </div>
    {community}
    <section className="reveal meanings"><div className="section-heading"><h2>丢失的意义</h2><span>翻译之间的余韵</span></div>
      {bar.confidence === 'low' && <p className="notice">成色存疑，欢迎质疑</p>}
      <ol className="layers">{bar.lost.map((layer, i) => isVisibleLayer(layer) && <li key={i} data-chosen={chosen === i}>
        <div className="layer-heading"><span className="layer-number" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
          {chosen === i && <span className="chosen-mark">✦ 魔法来源</span>}</div>
        <p className="layer-meaning">{layer.meaning}</p>
        <LayerSources layer={layer} bar={bar} onReference={showReference} />
        {[...new Set(layer.cite)].map(id => {
          const row = byId.get(id)
          if (!row) return null
          const repeated = displayed.has(id)
          displayed.add(id)
          const label = <><span translate="no" className="notranslate">{row.author}</span><span>{' · ' + (row.type === 'Article' ? '文章' : '回答')}</span></>
          return repeated ? <a className="source-label repeated-source" key={id} href={row.url} target="_blank" rel="noreferrer">{label}<span> ↗</span></a>
            : <details className="layer-citation" key={id} id={referenceId(id)} tabIndex={-1}>
              <summary><span className="excerpt-preview notranslate" translate="no">{row.excerpt}</span><span className="source-label">{label}<span className="expand-label">展开摘录</span></span></summary>
              <blockquote><p translate="no" className="notranslate">{row.excerpt}</p><a href={row.url} target="_blank" rel="noreferrer" translate="no" className="notranslate">{row.question} ↗</a></blockquote>
            </details>
        })}
      </li>)}</ol>
    </section>
    <CitationList rows={bar.citations} used={used} />
    <AskZhihu key={bar.id} bar={bar} />
  </article>
}
