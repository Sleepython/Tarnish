import type { ForgeStage } from '../../../server/src/stores/types'
import computer from '../assets/kanshan/computer.webp'
import still from '../assets/kanshan/computer-still.webp'
import idle from '../assets/kanshan/idle.webp'

const stages: Record<ForgeStage, string> = { search: '正在检索知乎讨论…', analysis: '正在寻找丢失的意义…', magic: '正在刻银…' }

export default function ForgingLoader({ busy, error, result, stage = 'search' }: {
  busy: boolean; error: string; result?: { front: string; back: string; frontLang?: string; backLang?: string }; stage?: ForgeStage
}) {
  const message = busy ? stages[stage] : error || (result
    ? `刻银完成：${result.front} / ${result.back}` : '刘看山在等一个词')
  return <div className={'status forging-status' + (error ? ' error' : '')}>
    <span className="kanshan-slot" aria-hidden="true"><picture>
      <source media="(prefers-reduced-motion: reduce)" srcSet={busy ? still : idle} />
      <img src={busy ? computer : idle} width="128" height="128" alt="" />
    </picture></span><span className="mixed-words" role={error ? 'alert' : 'status'}>{!busy && !error && result ? <>
      <span>刻银完成：</span><span translate="no" className="notranslate" lang={result.frontLang === 'other' ? 'und' : result.frontLang}>{result.front}</span>
      <span> / </span><span translate="no" className="notranslate" lang={result.backLang === 'other' ? 'und' : result.backLang}>{result.back}</span>
    </> : <span>{message}</span>}</span>
  </div>
}
