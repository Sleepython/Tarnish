import type { ForgeStage } from '../../../server/src/stores/types'
import type { ReactNode } from 'react'
import EngraverMark from './EngraverMark'
import { forgeCopy } from '../lib/forge-copy'

export default function ForgingLoader({ busy, error, result, stage = 'search', children }: {
  busy: boolean; error: string; result?: { front: string; back: string; frontLang?: string; backLang?: string }; stage?: ForgeStage; children?:ReactNode
}) {
  const message = busy ? forgeCopy.running[stage] : error || (result ? forgeCopy.complete : forgeCopy.idle)
  return <div className={'status forging-status' + (error ? ' error' : '') + (children ? ' with-progress' : '')}>
    <span className="engraver-slot"><EngraverMark busy={busy}/></span>{children??<span className="mixed-words" role={error ? 'alert' : 'status'}><span>{message}</span></span>}
  </div>
}
