import { useState, type FormEvent } from 'react'
import type { Citation } from '../types'
import { CitationRows } from './CitationList'

export default function CitationSearch() {
  const [rows, setRows] = useState<Citation[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setRows([])
    setMessage('正在检索引用……')
    try {
      const response = await fetch('/api/search', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ word: form.get('word'), targetLang: form.get('targetLang') }),
      })
      if (!response.ok) throw new Error()
      const result: Citation[] = await response.json()
      setRows(result)
      setMessage(result.length ? `找到 ${result.length} 条引用` : '没有找到匹配的引用')
    } catch { setMessage('检索失败，请稍后再试。') }
    finally { setBusy(false) }
  }
  return <section>
    <form onSubmit={search}>
      <input aria-label="检索词" name="word" required maxLength={20} defaultValue="缘分" />
      <select aria-label="目标语言" name="targetLang" defaultValue="en">
        <option value="en">英语</option><option value="zh">中文</option>
        <option value="yue">粤语</option><option value="ja">日语</option><option value="it">意大利语</option><option value="other">其他语言</option>
      </select>
      <button disabled={busy}>检索引用</button>
    </form>
    <p role="status">{message}</p>
    <CitationRows rows={rows} />
  </section>
}
