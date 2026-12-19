import { useId } from 'react'

// Original geometric artwork: a silver ingot and engraving tool, no third-party character.
export default function EngraverMark({ busy = false, variant = 'workbench' }: { busy?: boolean; variant?: 'workbench' | 'magic' | 'ask' }) {
  const id = useId().replace(/:/g, '')
  return <svg className={`engraver-mark engraver-${variant}`} data-active={busy} viewBox="0 0 120 96" aria-hidden="true" focusable="false">
    <defs><linearGradient id={id} x2="0" y2="1"><stop stopColor="#f0f1f2"/><stop offset=".45" stopColor="#9ea5ae"/><stop offset=".6" stopColor="#d9dce1"/><stop offset="1" stopColor="#6e7783"/></linearGradient></defs>
    <ellipse cx="56" cy="80" rx="44" ry="6" fill="#080a0d" opacity=".35"/>
    <path d="M12 48h86v27H12z" fill="#6d7580" stroke="#adb4be" strokeWidth="1.5"/>
    <rect x="12" y="43" width="86" height="27" rx="4" fill={`url(#${id})`}/>
    <path d="M23 50h61M23 55h52M23 60h59" stroke="#fff" strokeOpacity=".15"/>
    <path className="engraver-cut" d="M47 58l8-7 8 6" fill="none" stroke="var(--accent, #c9a96a)" strokeWidth="2"/>
    <g className="engraver-tool"><path d="M60 48L85 14l8 6-25 34-12 5z" fill="#c8cdd5" stroke="#636d79" strokeWidth="1.5"/><path d="M81 14l6-8 10 7-5 9z" fill="var(--accent, #c9a96a)"/><path d="M60 48l8 6-12 5z" fill="#eff1f3"/></g>
  </svg>
}
