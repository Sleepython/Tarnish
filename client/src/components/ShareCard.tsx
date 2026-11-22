import type { Ref } from 'react'
import type { SilverBar } from '../types'
import { languages } from './LanguagePicker'
import { isCracked } from '../lib/purity'
import { shareMeanings, shareSource, characters } from '../lib/share-card'
import './ShareCard.css'

function Face({ term, language, cracked, side }: { term: string; language: string; cracked: boolean; side: string }) {
  const size = characters(term).length <= 6 ? 94 : characters(term).length <= 12 ? 72 : 54
  return <div className="share-metal">
    <span className="share-metal-caption">{language} · {side}</span>
    <strong data-fit="term" style={{ fontSize: size }}>{term}</strong>
    {cracked && <svg className="share-fracture" viewBox="0 0 420 110" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="344,-1 331,18 335,24 320,35 324,43 309,60 312,63 301,77" />
      <polyline points="320,35 308,34 303,39 294,38" />
    </svg>}
  </div>
}
export default function ShareCard({ bar, dedication, qr, cardRef }: {
  bar: SilverBar; dedication: string; qr: string; cardRef: Ref<HTMLDivElement>
}) {
  const cracked = isCracked(bar)
  return <div className="share-card-stage" aria-hidden="true">
    <div className="share-card" ref={cardRef}>
      <header className="share-card-brand"><span>失译之银 <span lang="en">Tarnish</span></span><span className="share-brand-rule" /></header>
      {dedication && <p className="share-dedication">送给 {dedication}</p>}
      <div className="share-faces">
        <Face term={bar.front} language={languages[bar.frontLang]} cracked={cracked} side="正面" />
        <div className="share-translation"><span />译作<span /></div>
        <Face term={bar.back} language={languages[bar.backLang]} cracked={cracked} side="背面" />
      </div>
      <section className="share-meanings"><h3>翻译之间，丢失了</h3>
        {shareMeanings(bar).map((meaning, i) => <p key={i}><span className="share-number">0{i + 1}</span><span>{meaning}</span></p>)}
      </section>
      <section className="share-spell"><h3>银条的魔法</h3><p data-fit="magic">{bar.magic}</p></section>
      <div className="share-card-evidence"><p>{shareSource(bar)}</p>
        {(cracked || bar.confidence === 'low') && <p className="share-card-status">{[bar.confidence === 'low' ? '成色存疑' : '', cracked ? '这根银条的意义仍在讨论中' : ''].filter(Boolean).join(' · ')}</p>}
      </div>
      <footer className="share-card-footer"><img src={qr} width="168" height="168" alt="" />
        <div><p>扫码看这根银条的知乎出处</p><p>也刻一根你自己的</p></div>
      </footer>
    </div>
  </div>
}
