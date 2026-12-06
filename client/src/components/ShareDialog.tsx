import { useEffect, useRef, useState } from 'react'
import type { SilverBar } from '../types'
import { dedicationText, saveMode, shareFilename } from '../lib/share-card'
import { cachedCard, cardKey, renderCard, type CardImage } from '../lib/share-render'

export default function ShareDialog({ bar, url }: { bar: SilverBar; url: string }) {
  const [dedication, setDedication] = useState('')
  const [image, setImage] = useState<{ key: string; data: CardImage }>()
  const [failed, setFailed] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [sharing, setSharing] = useState(false)
  const firstRender = useRef(true)
  const key = cardKey(bar, dedication.trim(), url)
  const ready = image?.key === key
  useEffect(() => {
    let active = true
    setFailed(false)
    setSaveMessage('')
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
  let canShare = false
  try { canShare = !!file && !!navigator.share && !!navigator.canShare?.({ files: [file] }) } catch { /* 下载仍可用 */ }
  const mode = saveMode(navigator.userAgent, canShare, navigator.maxTouchPoints)
  function download() {
    if (!ready) return
    // 预览使用 data URL，兼容现有 img-src 'self' data: 策略。
    const link = document.createElement('a')
    link.href = image.data.dataUrl
    link.download = filename
    document.body.appendChild(link); link.click(); link.remove()
  }
  return <>
    {failed ? <p role="alert">卡片生成失败，可以先复制链接分享</p> : !ready && <p role="status">正在铸卡……</p>}
    {image && !failed && <img className={'share-preview' + (!ready ? ' share-preview-pending' : '')} src={image.data.dataUrl}
      alt={bar.front + ' → ' + bar.back + ' 的分享卡片'} width="1080" height="1440" />}
    <label className="share-dedication-input"><span>送给谁？（可不填）</span>
      <input value={dedication} onChange={e => setDedication(dedicationText(e.target.value))} placeholder="最多 20 字" autoComplete="off" />
    </label><p className="share-dedication-hint">赠言仅用于这张卡片，不会上传。</p>
    {mode === 'wechat' ? <p>长按图片保存或发送给朋友</p> : <div className="share-save-actions">
      {mode === 'share' && <button disabled={!ready || failed || sharing} type="button" onClick={async () => {
        if (!file) return
        setSharing(true)
        try { await navigator.share({ files: [file] }) }
        catch (error) { if (!(error instanceof Error && error.name === 'AbortError')) setSaveMessage('系统分享不可用，请保存图片后发送。') }
        finally { setSharing(false) }
      }}>分享</button>}
      <button disabled={!ready || failed} type="button" onClick={download}>保存图片</button>
    </div>}
    {saveMessage && <p role="status">{saveMessage}</p>}
  </>
}
