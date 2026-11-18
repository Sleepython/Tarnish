import { useEffect, useState } from 'react'
import { listBars } from '../api'
import type { SilverBar } from '../types'
import { isCracked } from '../lib/purity'
import PurityMeter from '../components/PurityMeter'

export default function VaultPage() {
  const [bars, setBars] = useState<SilverBar[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    async function refresh() {
      setBusy(true)
      setError('')
      try {
        const rows = await listBars()
        if (active) setBars(rows)
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : '银库读取失败')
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
  }, [attempt])
  return <main className="vault-page"><header className="masthead"><p className="eyebrow">词语的收藏室 · THE SILVER ARCHIVE</p><h1>银库</h1><p>看看词语之间留下的意义。</p></header>
    {busy && <p role="status">正在读取银库……</p>}
    {error && <div role="alert"><p className="error">{error}</p><button onClick={() => setAttempt(attempt + 1)}>重新读取</button></div>}
    {!busy && !error && !bars.length && <p>银库还是空的。<a href="#/">去刻第一根银条</a></p>}
    <div className="vault-grid">{bars.map(bar => <a className="vault-card" key={bar.id} href={'#/bars/' + encodeURIComponent(bar.id)} aria-label={'查看 ' + bar.front}>
      <div className="ingot"><span className="metal-face"><small>{bar.frontLang.toUpperCase()}</small>
        <strong className={Array.from(bar.front).length > 18 ? 'long-term' : undefined}>{bar.front}</strong>
        {isCracked(bar) && <svg className="fracture" viewBox="0 0 420 110" preserveAspectRatio="none" aria-hidden="true"><polyline points="344,-1 331,18 335,24 320,35 324,43 309,60 312,63 301,77" /></svg>}
      </span></div><p className="vault-pair">{bar.front} <span aria-hidden="true">→</span> {bar.back}</p>
      <PurityMeter bar={bar} />
    </a>)}</div>
  </main>
}
