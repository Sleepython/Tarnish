import { useEffect, useRef, useState, type ComponentType } from 'react'
import type { SilverBar } from '../types'
import { shareUrl } from '../lib/share-card'
import { copyText } from '../lib/share-panel'
import ShareCopyText from './ShareCopyText'
import './ShareButton.css'

export default function ShareButton({ bar }: { bar: SilverBar }) {
  const [open, setOpen] = useState(false)
  const [Content, setContent] = useState<ComponentType<{ bar: SilverBar; url: string; onClose: () => void }> | null>(null)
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
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, a[href]')]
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
        : Content ? <Content bar={bar} url={url} onClose={() => setOpen(false)} /> : <p role="status">正在铸卡……</p>}
      {(!Content || failed) && <div className="share-link"><button type="button" onClick={async () => {
        const result = await copyText(url)
        setCopyMessage(result === 'manual' ? 'manual' : '链接已复制')
      }}><span>复制链接</span></button>
        {copyMessage === 'manual' ? <ShareCopyText text={url} manual /> : <span role="status">{copyMessage}</span>}
      </div>}
    </dialog>}
  </>
}
