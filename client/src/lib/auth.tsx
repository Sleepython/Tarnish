import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { getMe, logout } from '../api'
import type { AuthUser } from '../../../server/src/auth/types'

const AuthContext = createContext({ enabled: false, user: null as AuthUser | null, message: '', busy: false,
  signOut: async () => {} })
export const useAuth = () => useContext(AuthContext)

export function AuthProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = useCallback(async () => {
    if (!enabled) return
    try { const data = await getMe(); setUser(data.user) }
    catch { setUser(null); setMessage('暂时无法确认登录状态，请稍后刷新。') }
  }, [enabled])
  useEffect(() => {
    if (!enabled) { setUser(null); return }
    let active = true
    const update = () => { if (active) void refresh() }
    update()
    const timer = window.setInterval(update, 60_000)
    window.addEventListener('focus', update)
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', update) }
  }, [enabled, refresh])
  useEffect(() => {
    if (!enabled) return
    const url = new URL(location.href), status = url.searchParams.get('auth')
    if (!status) return
    setMessage(status === 'success' ? '已用知乎登录。' : status === 'busy' ? '登录请求较多，请稍后再试。'
      : '知乎授权未完成，请重新登录；你仍可继续刻银。')
    url.searchParams.delete('auth')
    history.replaceState(null, '', url.pathname + url.search + url.hash)
  }, [enabled])
  async function signOut() {
    setBusy(true)
    try { await logout(); setUser(null); setMessage('已退出知乎登录。') }
    catch { setMessage('暂时无法退出，请稍后重试。') }
    finally { setBusy(false) }
  }
  return <AuthContext.Provider value={{ enabled, user, message, busy, signOut }}>{children}</AuthContext.Provider>
}
