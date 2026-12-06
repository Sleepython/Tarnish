import type { SilverBar } from '../types'
import { purity } from '../lib/purity'

export default function PurityMeter({ bar }: { bar: SilverBar }) {
  const value = purity(bar)
  return <div className="purity" data-low={bar.confidence === 'low' || value < 60}>
    <label><span>成色 </span><strong>{`${value}%`}</strong><meter min="0" max="100" value={value} aria-label="银条成色" /></label>
  </div>
}
