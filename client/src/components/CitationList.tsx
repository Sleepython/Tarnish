import type { Citation } from '../types'

export function CitationRows({ rows }: { rows: Citation[] }) {
  return <ol className="citations">{rows.map(row => <li key={row.id}>
    <span className="citation-type">{row.type === 'Article' ? '文章' : '回答'}</span>
    <a href={row.url} target="_blank" rel="noreferrer" translate="no" className="notranslate">{row.question}</a>
    <p className="muted"><span translate="no" className="notranslate">{row.author}</span><span>{' · ' + { zhihu_search: '知乎搜索', knowledge: '知识库', local: '本地语料' }[row.source]}</span>
      {row.votes != null && <span>{` · ${row.votes} 赞同`}</span>}</p>
    <p translate="no" className="notranslate">{row.excerpt}</p>
  </li>)}</ol>
}

export default function CitationList({ rows, used }: { rows: Citation[]; used: Set<string> }) {
  const cited = rows.filter(row => used.has(row.id))
  const others = rows.filter(row => !used.has(row.id))
  return <details className="sources"><summary><span>引用出处 </span><span className="source-count">{`${cited.length} 条引用`}</span></summary>
    {cited.length ? <CitationRows rows={cited} /> : <p className="muted">本次释义没有引用知乎摘录。</p>}
    {others.length > 0 && <details><summary><span>更多相关讨论 </span><small>{`（${others.length}）`}</small></summary><CitationRows rows={others} /></details>}
  </details>
}
