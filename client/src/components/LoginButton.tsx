import { useAuth } from '../lib/auth'
import { useEffect, useId, useRef, useState } from 'react'
import kanshan from '../assets/kanshan/idle.webp'

export default function LoginButton() {
  const { enabled, user, message, busy, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const exit = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  useEffect(() => {
    if (!open) return
    exit.current?.focus()
    const outside = (event: PointerEvent) => { if (!area.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])
  useEffect(() => { setOpen(false) }, [enabled, user?.hashId])
  if (!enabled) return null
  return <div className="login-area" ref={area} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false)
  }}>
    <div className="login-controls">
      {user ? <>
        <button className="account-trigger" ref={trigger} aria-label={'账号菜单：' + user.nickname} aria-expanded={open} aria-controls={menuId}
          onClick={() => setOpen(value => !value)}>
          {user.avatarUrl ? <img className="login-avatar" src={user.avatarUrl} alt="" referrerPolicy="no-referrer" />
            : <span className="login-avatar avatar-placeholder notranslate" translate="no" aria-hidden="true">{Array.from(user.nickname)[0] || '我'}</span>}
          <span className="login-name notranslate" translate="no">{user.nickname}</span>
        </button>
        {open && <div className="account-menu" id={menuId}>
          <p translate="no" className="notranslate">{user.nickname}</p><button ref={exit} disabled={busy} onClick={() => void signOut().then(() => setOpen(false))}>{busy ? '退出中…' : '退出'}</button>
        </div>}
      </> : <a className="zhihu-login" href="/api/auth/login" aria-label="用知乎登录">
        {/* 刘看山为知乎官方赛事素材，仅限比赛期间使用；原图等比缩放，不裁切或改色。 */}
        <img src={kanshan} alt="" /><span className="login-label-desktop">用知乎登录</span><span className="login-label-mobile" aria-hidden="true">登录</span>
      </a>}
    </div>
    {message && <span className="login-message" role="status">{message}</span>}
  </div>
}
