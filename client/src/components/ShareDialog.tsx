import { useEffect, useRef, useState } from 'react'
import type { SilverBar } from '../types'
import { dedicationText, shareFilename } from '../lib/share-card'
import { cachedCard, cardKey, renderCard, type CardImage } from '../lib/share-render'
import { canShareImage, copyText, nativeShare } from '../lib/share-panel'
import ShareCopyText from './ShareCopyText'

export default function ShareDialog({ bar, url }: { bar: SilverBar; url: string; onClose: () => void }) {
  const [dedication, setDedication] = useState('')
  const [image, setImage] = useState<{ key: string; data: CardImage }>()
  const [failed, setFailed] = useState(false)
  const [message, setMessage] = useState('')
  const [manual, setManual] = useState('')
  const [busy, setBusy] = useState(false)
  const firstRender = useRef(true)
  const key = cardKey(bar, dedication.trim(), url)
  const ready = image?.key === key
  useEffect(() => {
    let active = true
    setFailed(false)
    const delay = firstRender.current ? 0 : 500
    firstRender.current = false
    const hit = cachedCard(key)
    if (hit) { setImage({ key, data: hit }); return }
    const timer = window.setTimeout(() => {
      renderCard(bar, dedication.trim(), url).then(data => { if (active) setImage({ key, data }) })
        .catch(() => { if (active) setFailed(true) })
    }, delay)
    return () => { active = false; window.clearTimeout(timer) }
  }, [key])
  const filename = shareFilename(bar.front)
  const file = ready ? new File([image.data.blob], filename, { type: 'image/png' }) : undefined
  function download() {
    if (!ready) return
    const link = document.createElement('a')
    link.href = image.data.dataUrl; link.download = filename
    document.body.appendChild(link); link.click(); link.remove()
  }
  return <>
    {failed ? <p role="alert"><span>卡片生成失败，可以先复制链接分享</span></p> : !ready && <p role="status"><span>正在铸卡……</span></p>}
    {image && !failed && <img className={'share-preview' + (!ready ? ' share-preview-pending' : '')} src={image.data.dataUrl}
      alt={bar.front + ' → ' + bar.back + ' 的分享卡片'} width="1080" height="1440" />}
    <label className="share-dedication-input"><span>送给谁？（可不填）</span>
      <input value={dedication} onChange={e => setDedication(dedicationText(e.target.value))} placeholder="最多 20 字" autoComplete="off" />
    </label><p className="share-dedication-hint"><span>赠言仅用于这张卡片，不会上传。</span></p>
    <div className="share-panel-actions">
      <button className="primary" disabled={busy} type="button" onClick={async () => {
        setBusy(true); setManual(''); setMessage('')
        const result = await copyText(url)
        if (result === 'manual') setManual(url)
        else setMessage('链接已复制')
        setBusy(false)
      }}><span>复制链接</span></button>
      <button disabled={!ready || failed || busy} type="button" onClick={download}><span>下载图片</span></button>
      {canShareImage(file) && <button disabled={busy || failed} type="button" onClick={async () => {
        if (!file) return
        setBusy(true); setMessage(''); setManual('')
        const result = await nativeShare({ files: [file], title: `失译之银：${bar.front} → ${bar.back}`, url })
        if (result === 'failed') setMessage('系统分享不可用，请下载图片后发送。')
        setBusy(false)
      }}><span>系统分享</span></button>}
    </div>
    <p role="status" className="share-panel-status"><span>{message}</span></p>
    {manual && <ShareCopyText text={manual} manual />}
  </>
}
