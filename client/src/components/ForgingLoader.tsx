import { useEffect, useState } from 'react'
import computer from '../assets/kanshan/computer.webp'
import still from '../assets/kanshan/computer-still.webp'
import idle from '../assets/kanshan/idle.webp'

const stages = ['正在知乎里收集银素……', '正在对齐两面的意义……', '正在刻入银条……']

export default function ForgingLoader({ busy, error, result }: {
  busy: boolean; error: string; result?: { front: string; back: string }
}) {
  const [stage, setStage] = useState(0)
  useEffect(() => {
    setStage(0)
    if (!busy) return
    const timers = stages.slice(1).map((_, i) => window.setTimeout(() => setStage(i + 1), (i + 1) * 2000))
    return () => timers.forEach(window.clearTimeout)
  }, [busy])
  const message = busy ? stages[stage] : error || (result
    ? `刻银完成：${result.front} / ${result.back}` : '刘看山在等一个词')
  return <div className={'status forging-status' + (error ? ' error' : '')}>
    <span className="kanshan-slot" aria-hidden="true"><picture>
      <source media="(prefers-reduced-motion: reduce)" srcSet={busy ? still : idle} />
      <img src={busy ? computer : idle} width="128" height="128" alt="" />
    </picture></span><span role={error ? 'alert' : 'status'}>{message}</span>
  </div>
}
