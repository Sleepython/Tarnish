import { useEffect, useState } from 'react'
import { getBar, listBars } from '../api'
import type { SilverBar as Bar } from '../types'
import SilverBar from '../components/SilverBar'
import ResultCard from '../components/ResultCard'
import Community from '../components/Community'
import { isCracked } from '../lib/purity'
import { groupBars, groupKey, targetLabel } from '../lib/vault'

export default function BarPage({ id }: { id: string }) {
  const [bar, setBar] = useState<Bar>()
  const [siblings, setSiblings] = useState<Bar[]>([])
  const [groupError, setGroupError] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    async function refresh() {
      setBusy(true)
      setError('')
      try {
        const found = await getBar(id)
        if (active) {
          setBar(found)
          if (!found) setError('银库中没有这根银条')
        }
        if (found) {
          try {
            const rows = await listBars()
            const members = groupBars([...rows.filter(row => row.id !== found.id), found]).find(group => group.key === groupKey(found))?.members ?? [found]
            if (active) { setSiblings(members); setGroupError('') }
          } catch { if (active) setGroupError('其他译法暂时无法读取，可以稍后重试。') }
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : '读取失败')
      } finally { if (active) setBusy(false) }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [id, attempt])
  return <main className="detail-page"><header className="breadcrumbs"><a href="#/vault">银库</a><span aria-hidden="true">/</span><h1>{bar ? <span translate="no" className="notranslate" lang={bar.frontLang === 'other' ? 'und' : bar.frontLang}>{bar.front}</span> : <span>银条详情</span>}</h1></header>
    {busy && <p role="status">正在读取银条……</p>}
    {error && <div role="alert"><p className="error">{error}</p><button onClick={() => setAttempt(attempt + 1)}>重新读取</button></div>}
    {bar && !error && <>
      {groupError && <p role="status"><span>{groupError}</span> <button onClick={() => setAttempt(attempt + 1)}>重试</button></p>}
      {siblings.length > 1 && <nav className="translation-tabs" aria-label="这组词的不同译法">{siblings.map(row =>
        <a key={row.id} href={'#/bars/' + encodeURIComponent(row.id)} aria-current={row.id === id ? 'page' : undefined}><span translate="no" className="notranslate" lang={row.backLang === 'other' ? 'und' : row.backLang}>{row.back}</span>{targetLabel(row, siblings) && <span>{' · ' + targetLabel(row, siblings)}</span>}</a>)}</nav>}
      <div className="detail-bar"><SilverBar key={bar.id} bar={bar} cracked={isCracked(bar)} /></div>
      <ResultCard bar={bar} community={<Community bar={bar} onChange={setBar} />} />
    </>}
  </main>
}
