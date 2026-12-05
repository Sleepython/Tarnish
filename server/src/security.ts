import type { RequestHandler } from 'express'
import { readOAuthConfig } from './auth/oauth.js'

export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.removeHeader('X-Powered-By')
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  })
  if (process.env.NODE_ENV === 'production') {
    const avatars = (process.env.STORE ?? 'file') !== 'browser' && readOAuthConfig(process.env, () => {})
      ? ' https://*.zhimg.com https://zhimg.com' : ''
    res.set('Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:" + avatars + "; font-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'")
  }
  next()
}

// 单进程、固定窗口；缓存回放也受网络保护，但不消耗生成/追问的每日额度。
// 不信任客户端设备编号或自行解析 X-Forwarded-For；req.ip 由已配置的代理边界决定。
export function apiGuard(now = Date.now): RequestHandler {
  const clients = new Map<string, { until: number; reads: number; writes: number; votes: number; active: number }>()
  let active = 0
  let nextSweep = 0
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.path === '/health') return next()
    const time = now()
    if (time >= nextSweep) {
      for (const [key, entry] of clients) if (entry.until <= time && !entry.active) clients.delete(key)
      nextSweep = time + 60_000
    }
    const reject = () => res.set('Retry-After', '60').status(429).json({ error: '请求过于频繁，请稍后再试。' })
    const key = req.ip ?? req.socket.remoteAddress ?? 'unknown'
    let entry = clients.get(key)
    if (!entry) {
      if (clients.size >= 10_000) return reject()
      entry = { until: time + 60_000, reads: 0, writes: 0, votes: 0, active: 0 }
      clients.set(key, entry)
    } else if (entry.until <= time) {
      entry.until = time + 60_000
      entry.reads = entry.writes = entry.votes = 0
    }
    const write = req.method !== 'GET' && req.method !== 'HEAD'
    const vote = write && /^\/bars\/[^/]+\/vote\/?$/i.test(req.path)
    if (++entry.reads > 300 || (write && ++entry.writes > 60) || (vote && ++entry.votes > 30)) return reject()
    if (!write) return next()
    if (active >= 24 || entry.active >= 12) return reject()
    active++
    entry.active++
    let released = false
    const release = () => {
      if (released) return
      released = true
      active--
      entry.active--
    }
    res.once('finish', release)
    res.once('close', release)
    next()
  }
}
