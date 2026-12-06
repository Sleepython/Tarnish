import type { SilverBar } from '../types'
import PurityMeter from './PurityMeter'
import VoteButtons from './VoteButtons'
import { isCracked } from '../lib/purity'

export default function Community({ bar, onChange }: { bar: SilverBar; onChange: (bar: SilverBar) => void }) {
  return <section className="community" aria-label="社区校准">
    <PurityMeter bar={bar} />
    <VoteButtons key={bar.id} bar={bar} onChange={onChange} />
    {isCracked(bar) && <p className="notice" role="status">这根银条裂开了，它的意义仍在讨论中</p>}
    {!!bar.notes.length && <details><summary>{`大家的理解（${bar.notes.length}）`}</summary>
      <ul>{bar.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
    </details>}
  </section>
}
