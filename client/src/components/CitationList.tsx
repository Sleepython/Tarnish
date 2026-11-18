import type { Citation } from '../types'

export function CitationRows({ rows }: { rows: Citation[] }) {
  return <ol className="citations">{rows.map(row => <li key={row.id}>
    <span className="citation-type">{row.type === 'Article' ? '文章' : '回答'}</span>
    <a href={row.url} target="_blank" rel="noreferrer">{row.question}</a>
    <p className="muted">{row.author} · {{ zhihu_search: '知乎搜索', knowledge: '知识库', local: '本地语料' }[row.source]}
      {row.votes != null && ` · ${row.votes} 赞同`}</p>
    <p>{row.excerpt}</p>
  </li>)}</ol>
}

export default function CitationList({ rows, used }: { rows: Citation[]; used: Set<string> }) {
  const cited = rows.filter(row => used.has(row.id))
  const others = rows.filter(row => !used.has(row.id))
  return <details className="sources"><summary>引用出处 <span className="source-count">{cited.length} 条引用</span></summary>
    {cited.length ? <CitationRows rows={cited} /> : <p className="muted">本次释义没有引用知乎摘录。</p>}
    {others.length > 0 && <details><summary>更多相关讨论 <small>（{others.length}）</small></summary><CitationRows rows={others} /></details>}
  </details>
}
