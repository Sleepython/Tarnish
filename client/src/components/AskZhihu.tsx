import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SilverBar } from '../types'
import { askStream } from '../lib/ask-stream'
import KanshanPortrait from './KanshanPortrait'
import AnswerMarkdown from './AnswerMarkdown'

const presets = ['这个词在什么场合用？', '和相近的词有什么不同？', '能给一个使用例句吗？']

export default function AskZhihu({ bar }: { bar: SilverBar }) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [cached, setCached] = useState<boolean>()
  const controller = useRef<AbortController | undefined>(undefined)
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const pending = useRef(false)
  useEffect(() => () => { controller.current?.abort(); clearInterval(timer.current) }, [bar.id])

  async function ask(text: string) {
    if (pending.current || !text.trim()) return
    pending.current = true
    setQuestion(text); setAnswer(''); setError(''); setBusy(true); setCached(undefined)
    const abort = new AbortController()
    controller.current = abort
    const queue: string[] = []
    let finished = false
    timer.current = setInterval(() => {
      if (queue.length) setAnswer(value => value + queue.splice(0, 2).join(''))
      else if (finished) { clearInterval(timer.current); setBusy(false); pending.current = false }
    }, 16)
    try { await askStream(bar.id, text, abort.signal, chunk => queue.push(...Array.from(chunk)), setCached) }
    catch (cause) {
      if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : '暂时无法回答，请稍后再试。')
    } finally { finished = true }
  }
  function submit(event: FormEvent) { event.preventDefault(); void ask(question) }
  return <section className="ask-kanshan" aria-labelledby={'ask-' + bar.id}>
    <header><KanshanPortrait variant="ask" /><div>
      <h2 id={'ask-' + bar.id}>问问刘看山</h2><p className="mixed-words"><span>关于“</span><span translate="no" className="notranslate" lang={bar.frontLang === 'other' ? 'und' : bar.frontLang}>{bar.front}</span><span>”，还想知道什么？</span></p>
    </div></header>
    <div className="ask-presets">{presets.map(preset => <button key={preset} disabled={busy} onClick={() => void ask(preset)}>{preset}</button>)}</div>
    <form onSubmit={submit}>
      <label><span>你的问题</span><textarea value={question} onChange={event => setQuestion(event.target.value)} maxLength={200}
        rows={2} required disabled={busy} placeholder="问问用法、语境，或你在意的细微差别……" /></label>
      <button className="primary" disabled={busy || !question.trim()}>{busy ? '刘看山正在回答…' : '追问刘看山'}</button>
    </form>
    {(busy || answer) && <div className="ask-response" aria-busy={busy}>
      <p className="ask-attribution">{'由知乎直答回答' + (cached === true ? ' · 已读取缓存回答' : '')}</p>
      {answer ? <AnswerMarkdown text={answer} /> : busy && <p role="status">刘看山正在想……</p>}
      {!busy && !error && <p className="ask-status" role="status">回答完毕</p>}
    </div>}
    {error && <p className="error" role="alert">{error + (answer ? ' 以上为已收到的部分内容。' : '')}</p>}
  </section>
}
