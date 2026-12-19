import { useEffect, useState } from 'react'
import { listBars } from '../api'
import type { SilverBar } from '../types'
import { isCracked } from '../lib/purity'
import PurityMeter from '../components/PurityMeter'
import BrokenMetal from '../components/BrokenMetal'
import { forgeHash, readVaultFilters, selectVault, targetLabel, vaultHash, vaultLanguages, type VaultFilters } from '../lib/vault'

function VaultIngot({ bar }: { bar: SilverBar }) {
  const cracked = isCracked(bar)
  const inscription = <><small translate="no" className="notranslate">{bar.frontLang.toUpperCase()}</small>
    <strong translate="no" lang={bar.frontLang === 'other' ? 'und' : bar.frontLang} className={'notranslate' + (Array.from(bar.front).length > 18 ? ' long-term' : '')}>{bar.front}</strong></>
  return <div className="ingot"><span className={'metal-face' + (cracked ? ' broken-metal' : '')}>
    {cracked ? <BrokenMetal>{inscription}</BrokenMetal> : inscription}
  </span></div>
}

export default function VaultPage({ query = '' }: { query?: string }) {
  const [bars, setBars] = useState<SilverBar[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const filters = readVaultFilters(query)
  const groups = selectVault(bars, filters)
  const presentLanguages = new Set(bars.map(bar => bar.frontLang))
  function update(patch: Partial<VaultFilters>) {
    history.replaceState(null, '', vaultHash({ ...filters, ...patch }))
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  }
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
  return <main className="vault-page"><header className="masthead"><p className="eyebrow">词语的收藏室 · THE SILVER ARCHIVE</p><h1>银库</h1><p>看看翻译之间遗失的意义</p></header>
    <div className="vault-tools" role="search" aria-label="搜索和筛选银库">
      <label className="vault-search"><span>搜索原词或译词</span><input type="search" value={filters.q} placeholder="找一个词……"
        onChange={event => update({ q: event.target.value })} /></label>
      <label className="vault-language"><span>原语言</span><select value={filters.lang} onChange={event => update({ lang: event.target.value })}>
        <option value="">全部</option>{Object.entries(vaultLanguages).filter(([lang]) => presentLanguages.has(lang as SilverBar['frontLang']))
          .map(([lang, name]) => <option key={lang} value={lang}>{name}</option>)}
      </select></label>
      <label className="vault-sort"><span>排序</span><select value={filters.sort} onChange={event => update({ sort: event.target.value as VaultFilters['sort'] })}>
        <option value="latest">最新</option><option value="endorse">认可最多</option><option value="challenge">争议最多</option>
      </select></label>
      <label className="vault-cracked"><input type="checkbox" role="switch" checked={filters.cracked} onChange={event => update({ cracked: event.target.checked })} /><span>裂开的银条</span></label>
      {!busy && !error && <p className="vault-count" role="status">{`${groups.length} 组词语`}</p>}
    </div>
    {busy && <p role="status">正在读取银库……</p>}
    {error && <div role="alert"><p className="error">{error}</p><button onClick={() => setAttempt(attempt + 1)}>重新读取</button></div>}
    {!busy && !error && !groups.length && <p className="vault-empty"><span>{filters.cracked ? '暂时没有裂开的银条' : '没有找到，去刻一根？'}</span> <a href={forgeHash(filters.q)}>去刻银</a></p>}
    <div className="vault-grid">{groups.map(({ key, members, bar }) => <a className="vault-card" key={key} href={'#/bars/' + encodeURIComponent(bar.id)} aria-label={'查看 ' + bar.front}>
      {members.length > 1 && <span className="translation-count">{`${members.length} 种译法`}</span>}
      <VaultIngot bar={bar} /><p className="vault-pair"><span translate="no" className="notranslate" lang={bar.frontLang === 'other' ? 'und' : bar.frontLang}>{bar.front}</span> <span className="pair-arrow" aria-hidden="true">→</span> <span translate="no" className="notranslate" lang={bar.backLang === 'other' ? 'und' : bar.backLang}>{bar.back}</span>{targetLabel(bar, members) && <span>{' · ' + targetLabel(bar, members)}</span>}</p>
      <PurityMeter bar={bar} />
    </a>)}</div>
  </main>
}
