import type { Ref } from 'react'
import type { SilverBar } from '../types'
import { languages } from './LanguagePicker'
import { isCracked } from '../lib/purity'
import { shareMeanings, shareSource, shareSources, characters } from '../lib/share-card'
import './ShareCard.css'
import { attributionParts, wordLang } from '../lib/translation'

function Face({ term, language, lang, cracked = false, back = false }: { term: string; language: string; lang: string; cracked?: boolean; back?: boolean }) {
  const length = characters(term).length
  const size = length <= 6 ? 94 : length <= 12 ? 72 : 54
  return <div className={'share-metal ' + (back ? 'share-metal-back' : 'share-metal-front')}>
    <span className="share-metal-caption"><span translate="no" className="notranslate">{language}</span><span aria-hidden="true">·</span><span>{back ? '背面' : '正面'}</span></span>
    <strong data-fit="term" style={{ fontSize: size }} translate="no" className="notranslate" lang={wordLang(lang)}>{term}</strong>
    {cracked && <svg className="share-fracture" viewBox="0 0 420 110" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="344,-1 331,18 335,24 320,35 324,43 309,60 312,63 301,77" />
      <polyline points="320,35 308,34 303,39 294,38" />
    </svg>}
  </div>
}
export default function ShareCard({ bar, dedication, qr, exportDate, cardRef }: {
  bar: SilverBar; dedication: string; qr: string; exportDate: string; cardRef: Ref<HTMLDivElement>
}) {
  const cracked = isCracked(bar)
  const meaning = shareMeanings(bar)[0]
  const source = shareSource(bar)
  return <div className="share-card-stage" aria-hidden="true">
    <div className="share-card" ref={cardRef}>
      <header className="share-card-brand"><span className="wordmark share-wordmark"><span className="wordmark-zh notranslate" translate="no" lang="zh">失译之银</span><span className="wordmark-dot">·</span><span className="wordmark-en notranslate" translate="no" lang="en">Tarnish</span></span><span className="share-brand-rule" /></header>
      <p className="share-dedication">{dedication ? `To. ${dedication}` : ''}</p>
      <div className="share-faces">
        <Face term={bar.front} language={languages[bar.frontLang]} lang={bar.frontLang} cracked={cracked} />
        <div className="share-translation"><span /><span>译作</span><span /></div>
        <Face term={bar.back} language={languages[bar.backLang]} lang={bar.backLang} back />
      </div>
      <div className="share-story">
        {meaning && <section className="share-meanings"><h3>翻译之间丢失了</h3><p>{meaning}</p></section>}
        <section className="share-spell"><h3>于是这根银条能</h3><p data-fit="magic" style={{ fontSize: 38 }}>{bar.magic}</p></section>
      </div>
      <footer className="share-card-footer">
        <div className="share-footer-copy"><p className="share-card-evidence" data-source={source}>{attributionParts(source, bar.citations.map(row => row.author)).map((part, i) => <span key={i} {...(part.protected ? { translate: 'no' as const, className: 'notranslate' } : {})}>{part.text}</span>)}</p>
          {shareSources(bar).includes('dict') && <p className="share-dictionary-license notranslate" translate="no">词典依据：Wiktionary 等开放词典，CC BY-SA</p>}
          <p className="share-footer-invite">扫码看出处，也刻一根你自己的</p><time className="share-card-date" dateTime={exportDate}>{exportDate}</time></div>
        <div className="share-qr"><div className="share-qr-code" style={{ maskImage: `url("${qr}")`, WebkitMaskImage: `url("${qr}")` }}><img src={qr} width="158" height="158" alt="" /></div></div>
      </footer>
    </div>
  </div>
}
