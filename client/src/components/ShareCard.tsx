import type { Ref } from 'react'
import type { SilverBar } from '../types'
import { languages } from './LanguagePicker'
import { isCracked } from '../lib/purity'
import { shareMeanings, shareSource, characters } from '../lib/share-card'
import './ShareCard.css'

function Face({ term, language, cracked = false, back = false }: { term: string; language: string; cracked?: boolean; back?: boolean }) {
  const length = characters(term).length
  const size = length <= 6 ? 94 : length <= 12 ? 72 : 54
  return <div className={'share-metal ' + (back ? 'share-metal-back' : 'share-metal-front')}>
    <span className="share-metal-caption">{language} · {back ? '背面' : '正面'}</span>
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
  const meaning = shareMeanings(bar)[0]
  const source = [shareSource(bar), bar.confidence === 'low' ? '成色存疑' : '', cracked ? '意义仍在讨论中' : ''].filter(Boolean).join(' · ')
  return <div className="share-card-stage" aria-hidden="true">
    <div className="share-card" ref={cardRef}>
      <header className="share-card-brand"><span className="wordmark share-wordmark"><span className="wordmark-zh">失译之银</span><span className="wordmark-dot">·</span><span className="wordmark-en" lang="en">Tarnish</span></span><span className="share-brand-rule" /></header>
      <p className="share-dedication">{dedication ? `To. ${dedication}` : ''}</p>
      <div className="share-faces">
        <Face term={bar.front} language={languages[bar.frontLang]} cracked={cracked} />
        <div className="share-translation"><span />译作<span /></div>
        <Face term={bar.back} language={languages[bar.backLang]} back />
      </div>
      <div className="share-story">
        {meaning && <section className="share-meanings"><h3>翻译之间丢失了</h3><p>{meaning}</p></section>}
        <section className="share-spell"><h3>于是这根银条能</h3><p data-fit="magic" style={{ fontSize: 38 }}>{bar.magic}</p></section>
      </div>
      <div className="share-card-evidence"><p>{source}</p></div>
      <footer className="share-card-footer">
        <div className="share-footer-copy"><p>扫码看这根银条的知乎出处</p><span className="wordmark share-footer-wordmark"><span className="wordmark-zh">失译之银</span><span className="wordmark-dot">·</span><span className="wordmark-en" lang="en">Tarnish</span></span><p className="share-footer-invite">也刻一根你自己的</p></div>
        <div className="share-qr"><div className="share-qr-code" style={{ maskImage: `url("${qr}")`, WebkitMaskImage: `url("${qr}")` }}><img src={qr} width="200" height="200" alt="" /></div></div>
      </footer>
    </div>
  </div>
}
