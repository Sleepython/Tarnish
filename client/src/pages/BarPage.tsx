import { useEffect, useState } from 'react'
import { getBar } from '../api'
import type { SilverBar as Bar } from '../types'
import SilverBar from '../components/SilverBar'
import ResultCard from '../components/ResultCard'
import Community from '../components/Community'
import { isCracked } from '../lib/purity'

export default function BarPage({ id }: { id: string }) {
  const [bar, setBar] = useState<Bar>()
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
  return <main className="detail-page"><header className="breadcrumbs"><a href="#/vault">银库</a><span aria-hidden="true">/</span><h1>{bar?.front || '银条详情'}</h1></header>
    {busy && <p role="status">正在读取银条……</p>}
    {error && <div role="alert"><p className="error">{error}</p><button onClick={() => setAttempt(attempt + 1)}>重新读取</button></div>}
    {bar && !error && <>
      <div className="detail-bar"><SilverBar key={bar.id} bar={bar} cracked={isCracked(bar)} /></div>
      <ResultCard bar={bar} community={<Community bar={bar} onChange={setBar} />} />
    </>}
  </main>
}
