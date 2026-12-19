import type { ReactNode } from 'react'
import './BrokenMetal.css'

// Two clipped copies retain the original inscription and material on either side of the break.
// The second copy is decorative so assistive technology only reads the inscription once.
export default function BrokenMetal({ children }: { children: ReactNode }) {
  return <>{(['left', 'right'] as const).map(side => <span key={side}
    className={'broken-piece broken-' + side} aria-hidden={side === 'right' ? true : undefined}>
    {children}
    <svg className="broken-edge" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="54,0 51,18 53,32 48,49 51,64 47,81 49,100" vectorEffect="non-scaling-stroke" />
    </svg>
  </span>)}</>
}
