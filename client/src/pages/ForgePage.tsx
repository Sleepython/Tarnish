import { useReducer, useState, type FormEvent } from 'react'
import { forgeBar } from '../api'
import LanguagePicker from '../components/LanguagePicker'
import { initialLanguage, languageReducer } from '../lib/language'
import WordInput from '../components/WordInput'
import ForgingLoader from '../components/ForgingLoader'
import SilverBar from '../components/SilverBar'
import ResultCard from '../components/ResultCard'
import CitationSearch from '../components/CitationSearch'
import Community from '../components/Community'
import { isCracked } from '../lib/purity'
import type { ForgeStage } from '../../../server/src/stores/types'

const cacheNotice: Record<string, string> = {
  demo: '演示模式：已读取缓存银条', timeout: '生成超时，已返回已有缓存',
  'rate-limit': '知乎额度或频率受限，已返回已有缓存',
  'daily-limit': '今日新银已刻满，已返回已有缓存',
  'upstream-error': '生成服务暂不可用，已返回已有缓存',
}

export default function ForgePage({ initialWord = '' }: { initialWord?: string }) {
  const [{ word, source, target, automatic }, language] = useReducer(languageReducer, initialWord,
    value => languageReducer(initialLanguage, { type: 'input', value }))
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState<ForgeStage>('search')
  const [error, setError] = useState('')
  const [bar, setBar] = useState<Awaited<ReturnType<typeof forgeBar>>>()

  async function forge(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setError('')
    const term = word.trim()
    if (!term || Array.from(term).length > 20) { setError('请输入 1–20 个字符。'); return }
    if (source === target) { setError('请选择不同的原语言和目标语言。'); return }
    setBusy(true)
    setStage('search')
    setBar(undefined)
    try { setBar(await forgeBar({ word: term, sourceLang: source, targetLang: target }, setStage)) }
    catch (err) { setError(err instanceof TypeError ? '无法连接刻银服务，请检查网络后重试。'
      : err instanceof Error ? err.message : '刻银失败，请重试。') }
    finally { setBusy(false) }
  }

  return <main className="forge-page" data-has-result={!!bar}><header className="masthead"><h1 translate="no" className="notranslate" lang="zh">失译之银</h1>
    <p className="tarnish-title notranslate" translate="no" lang="en">Tarnish</p>
    <p>在银条两面刻下原词和译词，看看哪些意思遗失在了翻译之间。</p>
  </header>
  <section className="workbench" aria-label="刻银台"><form onSubmit={forge}>
    <ForgingLoader busy={busy} error={error} result={bar} stage={stage} />
    <fieldset disabled={busy} aria-label="输入词语与语言">
      <WordInput value={word} change={value => language({ type: 'input', value })} />
      <div className="language-pair"><LanguagePicker label="原语言" value={source} automatic={automatic}
        change={value => language({ type: 'manual', field: 'source', value })} />
        <button type="button" className="swap" aria-label="互换语言" onClick={() => language({ type: 'swap' })}>⇄</button>
        <LanguagePicker label="目标语言" value={target} automatic={automatic}
          change={value => language({ type: 'manual', field: 'target', value })} /></div>
      <button className="primary">{busy ? '刻银中…' : '刻银'}</button>
    </fieldset>
    {bar && <p role="status" className="status">{bar.fromCache ? cacheNotice[bar.cacheReason || ''] || '已读取缓存银条' : '银条已刻好'}</p>}
  </form><div className="workbench-display">
    <SilverBar key={bar?.id || 'blank'} bar={bar} cracked={bar && isCracked(bar)} />
  </div></section>
  {bar && <ResultCard key={bar.id} bar={bar} community={<Community bar={bar} onChange={updated => setBar(previous => ({ ...previous, ...updated }))} />} />}
  {import.meta.env.DEV && <details className="standalone"><summary>单独检索引用</summary><CitationSearch /></details>}
  </main>
}

