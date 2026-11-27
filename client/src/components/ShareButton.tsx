import { useEffect, useRef, useState, type ComponentType } from 'react'
import type { SilverBar } from '../types'
import { shareUrl } from '../lib/share-card'
import './ShareButton.css'

export default function ShareButton({ bar }: { bar: SilverBar }) {
  const [open, setOpen] = useState(false)
  const [Content, setContent] = useState<ComponentType<{ bar: SilverBar; url: string }> | null>(null)
  const [failed, setFailed] = useState(false)
  const [copyMessage, setCopyMessage] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const url = shareUrl(bar.id, window.location.origin)
  useEffect(() => {
    if (!open) return
    const node = dialog.current!
    node.showModal()
    let active = true
    setFailed(false)
    setCopyMessage('')
    import('./ShareDialog').then(module => { if (active) setContent(() => module.default) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false; node.close(); trigger.current?.focus() }
  }, [open])
  return <>
    <button ref={trigger} type="button" onClick={() => setOpen(true)}>分享</button>
    {open && <dialog className="share-dialog" ref={dialog} aria-labelledby="share-title" onKeyDown={event => {
      if (event.key !== 'Tab') return
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input')]
      const first = controls[0], last = controls.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }} onCancel={event => {
      event.preventDefault(); setOpen(false)
    }} onClick={event => {
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.target === event.currentTarget && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) setOpen(false)
    }}>
      <header className="share-dialog-heading"><h2 id="share-title">分享这根银条</h2><button type="button" autoFocus aria-label="关闭分享" onClick={() => setOpen(false)}>×</button></header>
      {failed ? <p role="alert">卡片生成失败，可以先复制链接分享</p>
        : Content ? <Content bar={bar} url={url} /> : <p role="status">正在铸卡……</p>}
      <div className="share-link"><button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(url); setCopyMessage('链接已复制') }
        catch { setCopyMessage('复制失败，请手动复制下面的链接。') }
      }}>复制链接</button><span role="status">{copyMessage}</span>
        {copyMessage.startsWith('复制失败') && <input aria-label="银条分享链接" readOnly value={url} onFocus={e => e.target.select()} />}
      </div>
    </dialog>}
  </>
}
