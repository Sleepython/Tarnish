import type { SilverBar } from '../types'
import { purity } from '../lib/purity'

export default function PurityMeter({ bar }: { bar: SilverBar }) {
  const value = purity(bar)
  return <div className="purity" data-low={bar.confidence === 'low' || value < 60}>
    <div className="purity-label"><span>成色 </span><strong>{`${value}%`}</strong>
      {/* Paint the track ourselves: native meter colors vary across WebKit/iOS. */}
      <span className="purity-track" role="meter" aria-label="银条成色" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={`${value}%`}>
        <span className="purity-fill" aria-hidden="true" style={{ width: `${value}%` }} />
      </span>
    </div>
  </div>
}
