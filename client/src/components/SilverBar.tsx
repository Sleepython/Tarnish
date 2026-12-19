import { useEffect, useState } from 'react'
import type { SilverBar as Bar } from '../types'
import { languages } from './LanguagePicker'
import BrokenMetal from './BrokenMetal'

function Face({ term, lang, reverse = false, hidden = false, cracked = false }: {
  term?: string; lang?: string; reverse?: boolean; hidden?: boolean; cracked?: boolean
}) {
  const content = term ? <>
      <small className="face-caption"><span translate="no" className="notranslate">{lang?.toUpperCase()}</span><span aria-hidden="true">·</span><span>{reverse ? '背面' : '正面'}</span></small>
      <strong translate="no" lang={lang === 'other' ? 'und' : lang} className={'notranslate' + (Array.from(term).length > 18 ? ' long-term' : '')}>{term}</strong>
      {!reverse && <span className="sheen" />}
      <span className="angle-glint" aria-hidden="true" />
    </> : <span className="blank-mark"><span aria-hidden="true" translate="no" className="notranslate" lang="zh">缘分</span><span className="idle-glint" /></span>
  return <span className={'metal-face' + (reverse ? ' reverse' : '') + (cracked ? ' broken-metal' : '')} aria-hidden={hidden}>
    {cracked ? <BrokenMetal>{content}</BrokenMetal> : content}
  </span>
}

export default function SilverBar({ bar, cracked = false,revealBack }: { bar?: Pick<Bar,'front'|'back'|'frontLang'|'backLang'>; cracked?: boolean; revealBack?:boolean }) {
  const [back, setBack] = useState(false)
  const [flipping, setFlipping] = useState(false)
  useEffect(()=>{
    if(revealBack===undefined||back===revealBack)return
    setBack(revealBack);setFlipping(true)
  },[revealBack,back])
  useEffect(() => {
    if (!flipping) return
    const timer = window.setTimeout(() => setFlipping(false), 800)
    return () => window.clearTimeout(timer)
  }, [flipping])
  return <div className="bar-stage">
    {bar ? <button type="button" className="ingot" aria-pressed={back} data-flipping={flipping}
      aria-label={back ? bar.back + '，翻回正面' : bar.front + '，翻看译词'} onClick={() => {
        if (flipping) return
        setBack(!back); setFlipping(true)
      }}>
      <span className={'ingot-body' + (cracked ? ' cracked' : '')}><span className="rotor">
        <Face term={bar.front} lang={bar.frontLang} hidden={back} cracked={cracked} />
        <Face term={bar.back} lang={bar.backLang} reverse hidden={!back} cracked={cracked} />
        <span className="metal-side left" aria-hidden="true" />
        <span className="metal-side right" aria-hidden="true" />
      </span></span>
    </button> : <div className="ingot" aria-hidden="true"><Face /></div>}
    <span>{bar ? languages[bar.frontLang] + ' → ' + languages[bar.backLang] + ' · 点击银条翻面' : '等待刻入词语'}</span>
  </div>
}
