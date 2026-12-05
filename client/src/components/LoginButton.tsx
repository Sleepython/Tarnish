import { useAuth } from '../lib/auth'

export default function LoginButton() {
  const { enabled, user, message, busy, signOut } = useAuth()
  if (!enabled) return null
  return <div className="login-area">
    <div className="login-controls">
      {user ? <>
        {user.avatarUrl && <img className="login-avatar" src={user.avatarUrl} alt="" referrerPolicy="no-referrer" />}
        <span className="login-name">{user.nickname}</span>
        <button disabled={busy} onClick={() => void signOut()}>{busy ? '退出中…' : '退出'}</button>
      </> : <a href="/api/auth/login">用知乎登录</a>}
    </div>
    {message && <span className="login-message" role="status">{message}</span>}
  </div>
}
