import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import type { Store } from '../stores/types.js'
import type { AuthRecord, AuthUser } from './types.js'

const TEN_MINUTES = 10 * 60_000, SEVEN_DAYS = 7 * 86400_000
const SESSION = 'silver_session', PENDING = 'silver_login'
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const random = () => randomBytes(32).toString('base64url')
function equal(a: string, b: string) {
  const left = Buffer.from(a), right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export type OAuthConfig = { appId: string; appKey: string; redirectUri: string; secret: string; secure: boolean; origin: string }
export function readOAuthConfig(env = process.env, warn: (message: string) => void = console.warn): OAuthConfig | undefined {
  if (env.ZHIHU_OAUTH_ENABLED !== 'true') return
  const names = ['ZHIHU_OAUTH_APP_ID', 'ZHIHU_OAUTH_APP_KEY', 'ZHIHU_OAUTH_REDIRECT_URI', 'SESSION_SECRET'] as const
  const missing = names.filter(name => !env[name]?.trim())
  if (missing.length) { warn('OAuth disabled; missing: ' + missing.join(', ')); return }
  try {
    const uri = env.ZHIHU_OAUTH_REDIRECT_URI!
    const url = new URL(uri)
    if (uri !== uri.trim() || url.username || url.password || url.hash || url.pathname !== '/api/auth/callback'
      || !(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1')))
      throw new Error()
    if (env.SESSION_SECRET!.length < 32) { warn('OAuth disabled; SESSION_SECRET must contain at least 32 characters'); return }
    return { appId: env.ZHIHU_OAUTH_APP_ID!, appKey: env.ZHIHU_OAUTH_APP_KEY!, redirectUri: uri,
      secret: env.SESSION_SECRET!, secure: url.protocol === 'https:', origin: url.origin }
  } catch { warn('OAuth disabled; invalid ZHIHU_OAUTH_REDIRECT_URI'); return }
}

// Match complete JSON strings first, so digits inside strings/escaped keys are untouched.
// Integer tokens become strings BEFORE JSON.parse; uid never passes through Number.
export function parseProfileJson(text: string): Record<string, unknown> {
  return JSON.parse(text.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    token => token.startsWith('"') ? token : JSON.stringify(token)))
}
function successfulPayload(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('OAuth response invalid')
  const body = raw as Record<string, unknown>
  for (const field of ['code', 'Code']) {
    if (body[field] !== undefined && !['0', '20000'].includes(String(body[field]))) throw new Error('OAuth response rejected')
  }
  const data = body.data
  if (data !== undefined && (!data || typeof data !== 'object' || Array.isArray(data))) throw new Error('OAuth response invalid')
  return data ? successfulPayload(data) : body
}
export function profileUser(raw: unknown): AuthUser {
  const body = successfulPayload(raw)
  if (typeof body.hash_id !== 'string' || !body.hash_id.trim() || body.hash_id.length > 256) throw new Error('OAuth identity missing')
  const uid = body.uid
  if (uid !== undefined && (typeof uid !== 'string' || !/^\d+$/.test(uid) || BigInt(uid) > 9223372036854775807n))
    throw new Error('OAuth uid invalid')
  let avatarUrl: string | undefined
  if (typeof body.avatar_path === 'string') {
    try {
      const avatar = new URL(body.avatar_path)
      if (avatar.protocol === 'https:' && !avatar.username && !avatar.password &&
        (avatar.hostname === 'zhimg.com' || avatar.hostname.endsWith('.zhimg.com'))) avatarUrl = avatar.href
    } catch { /* Missing or unusable avatar gets a neutral placeholder. */ }
  }
  return { hashId: body.hash_id, ...(uid === undefined ? {} : { uid }),
    nickname: typeof body.fullname === 'string' && body.fullname.trim() ? body.fullname.slice(0, 100) : '知乎用户',
    ...(avatarUrl ? { avatarUrl } : {}) }
}
async function readBody(response: globalThis.Response) {
  if (!response.ok || !response.body) throw new Error('OAuth request failed')
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []; let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > 64 * 1024) throw new Error('OAuth response too large')
      parts.push(value)
    }
    return Buffer.concat(parts).toString('utf8')
  } finally { await reader.cancel().catch(() => {}) }
}

export type OAuthOptions = { config?: OAuthConfig; fetch?: typeof fetch; now?: () => number }
export function createOAuth(store: Store, options: OAuthOptions = {}) {
  const config = options.config ?? readOAuthConfig()
  const enabled = !!config && !!store.auth
  if (config && !store.auth) console.warn('OAuth disabled; STORE requires persistent server sessions and votes (file/cloudbase)')
  const network = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args))
  const now = options.now ?? Date.now
  const router = Router()
  function sign(name: string, id: string) { return createHmac('sha256', config!.secret).update(name + ':' + id).digest('base64url') }
  function cookieId(req: Request, name: string) {
    const values = (req.headers.cookie ?? '').split(';').map(part => part.trim()).filter(part => part.startsWith(name + '='))
    if (values.length !== 1) return
    const value = values[0].slice(name.length + 1)
    const match = /^([\w-]{43})\.([\w-]{43})$/.exec(value)
    if (match && equal(match[2], sign(name, match[1]))) return match[1]
  }
  const key = (name: string, id: string) => digest(name + ':' + id)
  function setCookie(res: Response, name: string, id: string, maxAge: number) {
    res.cookie(name, id + '.' + sign(name, id), { httpOnly: true, sameSite: 'lax', secure: config!.secure, path: '/', maxAge })
  }
  function clearCookie(res: Response, name: string) {
    res.clearCookie(name, { httpOnly: true, sameSite: 'lax', secure: config!.secure, path: '/' })
  }
  async function remove(req: Request, res: Response, name: string) {
    const id = cookieId(req, name)
    clearCookie(res, name)
    if (id) await store.auth!.delete(key(name, id))
  }
  async function session(req: Request, res: Response): Promise<Extract<AuthRecord, { kind: 'session' }> | undefined> {
    if (!enabled) return
    const id = cookieId(req, SESSION)
    if (!id) { if (req.headers.cookie?.includes(SESSION + '=')) clearCookie(res, SESSION); return }
    const entry = await store.auth!.get(key(SESSION, id))
    if (!entry || entry.kind !== 'session' || entry.expiresAt <= now()) { await remove(req, res, SESSION); return }
    return entry
  }
  function sameOrigin(req: Request) {
    // JSON + no CORS blocks cross-origin scripts; validate browser origin when present too.
    return req.get('Sec-Fetch-Site') !== 'cross-site' && (!req.get('Origin') || req.get('Origin') === config!.origin)
  }
  async function voter(req: Request, res: Response) {
    if (!enabled) return
    if (!sameOrigin(req) || !req.is('application/json')) throw new Error('Auth request rejected')
    const entry = await session(req, res)
    return entry ? 'user:' + digest(entry.user.hashId) : undefined
  }
  if (enabled) {
    router.use(['/auth', '/me'], (_req, res, next) => { res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); next() })
    const starts = new Map<string, { count: number; until: number }>()
    router.get('/auth/login', async (req, res) => {
      if (!sameOrigin(req)) return res.redirect('/?auth=failed')
      for (const [ip, value] of starts) if (value.until <= now()) starts.delete(ip)
      const ip = req.ip ?? 'unknown', limit = starts.get(ip) ?? { count: 0, until: now() + TEN_MINUTES }
      if (starts.size >= 10_000 || ++limit.count > 20) return res.redirect('/?auth=busy')
      starts.set(ip, limit)
      try {
        await remove(req, res, PENDING)
        const id = random(), state = random()
        await store.auth!.put(key(PENDING, id), { kind: 'pending', state, expiresAt: now() + TEN_MINUTES })
        setCookie(res, PENDING, id, TEN_MINUTES)
        const url = new URL('https://openapi.zhihu.com/authorize')
        url.search = new URLSearchParams({ app_id: config!.appId, redirect_uri: config!.redirectUri, response_type: 'code', state }).toString()
        return res.redirect(url.href)
      } catch { return res.redirect('/?auth=failed') }
    })
    router.get('/auth/callback', async (req, res) => {
      // Consume before any network operation, including failures; no retry with the same cookie.
      clearCookie(res, PENDING)
      try {
        const id = cookieId(req, PENDING)
        if (!id) throw new Error()
        const pending = await store.auth!.take(key(PENDING, id))
        if (!pending || pending.kind !== 'pending' || pending.expiresAt <= now()) throw new Error()
        const state = req.query.state
        if (state !== undefined && (typeof state !== 'string' || !equal(state, pending.state))) throw new Error()
        if (req.query.error !== undefined || req.query.error_code !== undefined) throw new Error()
        const code = req.query.authorization_code ?? req.query.code
        if (typeof code !== 'string' || !code || code.length > 4096) throw new Error()
        const tokenResponse = await network('https://openapi.zhihu.com/access_token', {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ app_id: config!.appId, app_key: config!.appKey,
            grant_type: 'authorization_code', redirect_uri: config!.redirectUri, code }).toString(),
        })
        const token = successfulPayload(JSON.parse(await readBody(tokenResponse)))
        if (typeof token.access_token !== 'string' || !token.access_token || token.access_token.length > 16384) throw new Error()
        // This request is the only consumer of the token. Neither response nor token is persisted/logged.
        let profileResponse: globalThis.Response
        try {
          profileResponse = await network('https://openapi.zhihu.com/user', {
            redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { Authorization: 'Bearer ' + token.access_token },
          })
        } finally { delete token.access_token }
        const user = profileUser(parseProfileJson(await readBody(profileResponse)))
        await remove(req, res, SESSION)
        const sessionId = random()
        await store.auth!.put(key(SESSION, sessionId), { kind: 'session', user, expiresAt: now() + SEVEN_DAYS })
        setCookie(res, SESSION, sessionId, SEVEN_DAYS)
        return res.redirect('/?auth=success')
      } catch {
        await remove(req, res, SESSION).catch(() => {})
        return res.redirect('/?auth=failed')
      }
    })
    router.post('/auth/logout', async (req, res) => {
      if (!sameOrigin(req) || !req.is('application/json')) return res.status(403).json({ error: '请从本站退出登录。' })
      await remove(req, res, SESSION)
      await remove(req, res, PENDING)
      return res.json({ ok: true })
    })
    router.get('/me', async (req, res) => {
      const entry = await session(req, res)
      return res.json({ user: entry?.user ?? null, ...(entry ? { expiresAt: entry.expiresAt } : {}) })
    })
  }
  return { router, enabled, voter }
}
