import { useEffect, useState, type ReactNode } from 'react'
import computer from '../assets/kanshan/computer.webp'
import still from '../assets/kanshan/computer-still.webp'

const stages = ['正在知乎里收集银素……', '正在对齐两面的意义……', '正在刻入银条……']

export default function ForgingLoader({ character }: { character?: ReactNode }) {
  const [stage, setStage] = useState(0)
  useEffect(() => {
    const timers = stages.slice(1).map((_, i) => window.setTimeout(() => setStage(i + 1), (i + 1) * 2000))
    return () => timers.forEach(window.clearTimeout)
  }, [])
  return <div className="status forging-status" role="status"><span className="kanshan-slot" aria-hidden="true">{character ?? <picture>
    <source media="(prefers-reduced-motion: reduce)" srcSet={still} />
    <img src={computer} width="128" height="128" alt="" />
  </picture>}</span>{stages[stage]}</div>
}
