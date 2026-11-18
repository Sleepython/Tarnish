import type { SilverBar } from '../types'
import CitationList from './CitationList'
import AnswerExport from './AnswerExport'
import KanshanPortrait from './KanshanPortrait'
import AskZhihu from './AskZhihu'
import SupplementNote from './SupplementNote'

export default function ResultCard({ bar }: { bar: SilverBar }) {
  const used = new Set(bar.lost.flatMap(layer => layer.cite))
  const byId = new Map(bar.citations.map(row => [row.id, row]))
  return <article className="result" aria-label={bar.front + ' 的刻银结果'}>
    <div className="result-grid"><section className="reveal meanings"><h2>丢失的意义</h2>
      {bar.confidence === 'low' && <p className="notice">成色存疑，欢迎质疑</p>}
      <ol className="layers">{bar.lost.map((layer, i) => <li key={i}>
        <p>{layer.meaning}</p>
        {!layer.cite.length && <SupplementNote />}
        {[...new Set(layer.cite)].map(id => {
          const row = byId.get(id)
          return row ? <blockquote key={id}><p>{row.excerpt}</p>
            <a href={row.url} target="_blank" rel="noreferrer">{row.author} · {row.question}</a>
          </blockquote> : <span key={id}>引用记录缺失</span>
        })}
      </li>)}</ol>
    </section>
    <div className="effects"><section className="reveal magic"><KanshanPortrait variant="magic" /><h2>魔法效果</h2><p>{bar.magic}</p></section>
      <section className="reveal cost"><h2>代价</h2><p>{bar.cost}</p></section></div></div>
    <CitationList rows={bar.citations} used={used} /><AnswerExport answer={bar.answer} />
    <AskZhihu key={bar.id} bar={bar} />
  </article>
}
