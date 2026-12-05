import test from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import express from 'express'
import { createRoutes } from '../src/routes.ts'
import { readOAuthConfig, parseProfileJson, profileUser } from '../src/auth/oauth.ts'
import { FileStore } from '../src/stores/file.ts'
import { CloudBaseStore } from '../src/stores/cloudbase.ts'
import { BrowserStore } from '../src/stores/browser.ts'

const config = { appId: 'mock-app', appKey: 'mock-key', redirectUri: 'http://127.0.0.1:8787/api/auth/callback',
  secret: 'test-only-session-signing-material-32-plus', secure: false, origin: 'http://127.0.0.1:8787' }
const profile = '{"code":20000,"data":{"uid":969570047710216201,"hash_id":"mock-user","fullname":"测试答主","avatar_path":"https://picx.zhimg.com/avatar.jpg","email":"not-to-store"}}'
const seed = { id: '99999999-9999-4999-8999-999999999999', front: '本地测试', back: 'test', frontLang: 'zh', backLang: 'en',
  lost: [], citations: [], answer: '', magic: '测试', confidence: 'mid', endorse: 0, challenge: 0, notes: [], createdAt: '2026-01-01T00:00:00Z' }

async function fixture(options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'silver-oauth-')), root = pathToFileURL(dir + sep)
  const store = new FileStore(root), calls = []
  let time = Date.now(), server
  const network = async (url, init) => {
    calls.push({ url, init })
    if (url === 'https://openapi.zhihu.com/access_token') {
      if (options.tokenError) throw new Error('mock upstream secret must not escape')
      return Response.json(options.token ?? { code: 20000, data: { access_token: 'mock-token', expires_in: 3600 } })
    }
    assert.equal(url, 'https://openapi.zhihu.com/user')
    if (options.profileError) throw new Error('mock profile secret must not escape')
    return new Response(options.profile ?? profile, { status: options.profileStatus ?? 200 })
  }
  async function start(currentStore = store) {
    const app = express()
    app.use('/api', createRoutes(currentStore, [seed], { config: options.disabled ? undefined : options.config ?? config, fetch: network, now: () => time }))
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening')
  }
  await start()
  async function call(path, { cookie, body, headers = {} } = {}) {
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: server.address().port, path: '/api' + path,
        method: body === undefined ? 'GET' : 'POST', headers: { ...headers,
          ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) } }, res => {
        let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk })
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text,
          json: () => JSON.parse(text), cookies: res.headers['set-cookie'] ?? [] }))
      })
      req.on('error', reject); req.end(body === undefined ? undefined : JSON.stringify(body))
    })
  }
  function cookieOf(response, name) { return response.cookies.find(c => c.startsWith(name + '=') && !c.startsWith(name + '=;'))?.split(';')[0] }
  async function login(stateMode = 'absent') {
    const start = await call('/auth/login'), pending = cookieOf(start, 'silver_login')
    const state = new URL(start.headers.location).searchParams.get('state')
    const end = await call('/auth/callback?authorization_code=mock-code' +
      (stateMode === 'absent' ? '' : '&state=' + (stateMode === 'match' ? state : 'wrong')), { cookie: pending })
    return { start, end, pending, session: cookieOf(end, 'silver_session') }
  }
  return { call, login, calls, store, root, dir, advance: n => { time += n }, cookieOf,
    restart: async () => { await new Promise(resolve => server.close(resolve)); await start(new FileStore(root)) },
    close: async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }) } }
}

test('OAuth config defaults off; missing/invalid settings warn names only', () => {
  assert.equal(readOAuthConfig({}), undefined)
  const warnings = []
  assert.equal(readOAuthConfig({ ZHIHU_OAUTH_ENABLED: 'true', ZHIHU_OAUTH_APP_ID: 'do-not-echo' }, x => warnings.push(x)), undefined)
  assert.ok(warnings[0].includes('ZHIHU_OAUTH_APP_KEY') && !warnings[0].includes('do-not-echo'))
  const env = { ZHIHU_OAUTH_ENABLED: 'true', ZHIHU_OAUTH_APP_ID: config.appId, ZHIHU_OAUTH_APP_KEY: config.appKey,
    ZHIHU_OAUTH_REDIRECT_URI: config.redirectUri, SESSION_SECRET: config.secret }
  assert.equal(readOAuthConfig(env).secure, false)
  assert.equal(readOAuthConfig({ ...env, ZHIHU_OAUTH_REDIRECT_URI: 'https://example.org/api/auth/callback' }).secure, true)
  assert.equal(readOAuthConfig({ ...env, ZHIHU_OAUTH_REDIRECT_URI: 'http://example.org/api/auth/callback' }, () => {}), undefined)
})

test('profile uid is parsed losslessly, only hash_id establishes identity; fields minimized', () => {
  const user = profileUser(parseProfileJson(profile))
  assert.equal(user.uid, '969570047710216201')
  assert.equal(user.hashId, 'mock-user')
  assert.equal(user.email, undefined)
  assert.throws(() => profileUser(parseProfileJson('{"code":404,"data":"User does not exist"}')))
  assert.throws(() => profileUser(parseProfileJson('{"uid":123,"hash_id":" "}')))
  assert.throws(() => profileUser(parseProfileJson('{"uid":1e20,"hash_id":"user"}')))
  assert.throws(() => profileUser({ uid: 123, hash_id: 'user' }))
  assert.equal(parseProfileJson('{"fullname":"uid 969570047710216201 \\"quoted\\"","uid":123}').uid, '123')
})

test('missing state uses one-time signed pending cookie; token used once, never persisted; restart works', async () => {
  const f = await fixture()
  try {
    const flow = await f.login()
    assert.equal(flow.end.headers.location, '/?auth=success')
    assert.ok(flow.session)
    const authorize = new URL(flow.start.headers.location)
    assert.equal(authorize.searchParams.has('scope'), false)
    assert.equal(authorize.searchParams.get('redirect_uri'), config.redirectUri)
    assert.ok(authorize.searchParams.get('state'))
    assert.ok(flow.start.cookies.some(c => /HttpOnly/.test(c) && /SameSite=Lax/.test(c) && /Max-Age=600/.test(c)))
    assert.ok(flow.end.cookies.some(c => /^silver_session=/.test(c) && /Max-Age=604800/.test(c) && !/; Secure/.test(c)))
    assert.equal(f.calls.length, 2)
    const form = new URLSearchParams(f.calls[0].init.body)
    assert.equal(form.get('redirect_uri'), config.redirectUri)
    assert.equal(form.get('code'), 'mock-code')
    assert.deepEqual(Object.keys(f.calls[1].init.headers), ['Authorization'])
    assert.equal(f.calls[1].init.headers.Authorization, 'Bearer mock-token')
    const me = await f.call('/me', { cookie: flow.session })
    assert.equal(me.json().user.uid, '969570047710216201')
    for (const name of await readdir(join(f.dir, 'auth'))) {
      const raw = await readFile(join(f.dir, 'auth', name), 'utf8')
      assert.ok(!/mock-token|mock-key|not-to-store|access_token/.test(raw))
    }
    await f.restart()
    assert.equal((await f.call('/me', { cookie: flow.session })).json().user.hashId, 'mock-user')
    const replay = await f.call('/auth/callback?authorization_code=mock-code', { cookie: flow.pending })
    assert.equal(replay.headers.location, '/?auth=failed')
    assert.equal(f.calls.length, 2)
  } finally { await f.close() }
})

test('matching state succeeds; mismatch consumes pending record without network', async () => {
  const f = await fixture()
  try {
    assert.equal((await f.login('match')).end.headers.location, '/?auth=success')
    const bad = await f.login('wrong')
    assert.equal(bad.end.headers.location, '/?auth=failed')
    assert.equal((await f.call('/auth/callback?authorization_code=x', { cookie: bad.pending })).headers.location, '/?auth=failed')
    assert.equal(f.calls.length, 2)
  } finally { await f.close() }
})

test('missing/tampered/expired pending cookie and user cancellation never call provider', async () => {
  const f = await fixture()
  try {
    assert.equal((await f.call('/auth/callback?code=x')).headers.location, '/?auth=failed')
    const start = await f.call('/auth/login'), pending = f.cookieOf(start, 'silver_login')
    assert.equal((await f.call('/auth/callback?code=x', { cookie: pending + 'tampered' })).headers.location, '/?auth=failed')
    assert.equal((await f.call('/auth/callback?error=access_denied', { cookie: pending })).headers.location, '/?auth=failed')
    const next = await f.call('/auth/login')
    f.advance(601_000)
    assert.equal((await f.call('/auth/callback?code=x', { cookie: f.cookieOf(next, 'silver_login') })).headers.location, '/?auth=failed')
    assert.equal(f.calls.length, 0)
  } finally { await f.close() }
})

for (const [name, options, count] of [
  ['token exchange failure', { tokenError: true }, 1],
  ['HTTP 200 token business error', { token: { code: 404, access_token: 'invalid' } }, 1],
  ['profile request failure', { profileError: true }, 2],
  ['HTTP 200 user business error', { profile: '{"code":404,"data":"User does not exist"}' }, 2],
  ['missing hash_id', { profile: '{"code":20000,"data":{"fullname":"No identity"}}' }, 2],
  ['HTTP error despite valid body', { profileStatus: 401 }, 2],
]) test(name + ' clears login without leaking upstream content', async () => {
  const f = await fixture(options)
  try {
    const flow = await f.login()
    assert.equal(flow.end.headers.location, '/?auth=failed')
    assert.equal(flow.session, undefined)
    assert.equal(f.calls.length, count)
    assert.ok(!/mock-token|mock-key|upstream secret|User does not exist/.test(flow.end.text))
    assert.equal((await f.call('/me')).json().user, null)
  } finally { await f.close() }
})

test('session expiry and logout clear persisted sessions; forged cookie rejected; no auto-login', async () => {
  const f = await fixture()
  try {
    const flow = await f.login()
    assert.equal((await f.call('/me', { cookie: flow.session + 'tampered' })).json().user, null)
    assert.equal((await f.call('/auth/logout', { cookie: flow.session, body: {}, headers: { Origin: 'https://evil.example' } })).status, 403)
    assert.equal((await f.call('/auth/logout', { cookie: flow.session, body: {} })).status, 200)
    assert.equal((await f.call('/me', { cookie: flow.session })).json().user, null)
    const next = await f.login()
    f.advance(7 * 86400_000 + 1)
    assert.equal((await f.call('/me', { cookie: next.session })).json().user, null)
    assert.equal(f.calls.length, 4)
  } finally { await f.close() }
})

test('same hash_id gets one vote across sessions; anonymous device voting preserved', async () => {
  const f = await fixture()
  try {
    const first = await f.login(), second = await f.login()
    const url = '/bars/' + seed.id + '/vote'
    const results = await Promise.all([first, second].map(flow => f.call(url, { cookie: flow.session, body: { type: 'endorse' } })))
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
    const headers = { 'X-Silver-Device': randomUUID() }
    assert.equal((await f.call(url, { body: { type: 'challenge' }, headers })).status, 200)
    assert.equal((await f.call(url, { body: { type: 'endorse' }, headers })).status, 409)
    const bar = (await f.call('/bars/' + seed.id)).json()
    assert.equal(bar.endorse, 1); assert.equal(bar.challenge, 1)
    assert.ok(!JSON.stringify(bar).includes('_voters'))
  } finally { await f.close() }
})

test('HTTPS cookies Secure; duplicate callback concurrent consumption only exchanges once', async () => {
  const f = await fixture({ config: { ...config, redirectUri: 'https://example.org/api/auth/callback', origin: 'https://example.org', secure: true } })
  try {
    const start = await f.call('/auth/login'), pending = f.cookieOf(start, 'silver_login')
    assert.ok(start.cookies.some(c => /; Secure/.test(c)))
    const results = await Promise.all([1, 2].map(() => f.call('/auth/callback?code=mock-code', { cookie: pending })))
    assert.equal(results.filter(r => r.headers.location === '/?auth=success').length, 1)
    assert.equal(f.calls.length, 2)
    assert.ok(results.find(r => r.headers.location === '/?auth=success').cookies.some(c => /silver_session=.+;.*Secure/.test(c)))
  } finally { await f.close() }
})

test('CloudBase auth uses sessions collection and transactionally consumes pending records', async () => {
  const rows = new Map(); let transactions = 0
  const db = { collection(name) { assert.equal(name, 'sessions'); return { doc(key) { return {
    get: async () => ({ data: rows.has(key) ? [rows.get(key)] : [] }),
    set: async record => { rows.set(key, record) }, remove: async () => { rows.delete(key) },
  } } } }, async runTransaction(fn) {
    transactions++
    return fn({ collection: name => ({ doc: key => ({
      get: async () => ({ data: rows.get(key) }), remove: async () => { rows.delete(key) },
    }) }) })
  } }
  const auth = new CloudBaseStore(db).auth, key = 'a'.repeat(64)
  const record = { kind: 'pending', state: 'fixture', expiresAt: Date.now() + 60_000 }
  await auth.put(key, record)
  assert.deepEqual(await auth.get(key), record)
  assert.deepEqual(await auth.take(key), record)
  assert.equal(await auth.take(key), undefined)
  assert.equal(transactions, 2)
  assert.equal(new BrowserStore().auth, undefined)
})

test('flag off keeps config, anonymous votes and absent auth endpoints; no auth files or calls', async () => {
  const previous = process.env.ZHIHU_OAUTH_ENABLED
  process.env.ZHIHU_OAUTH_ENABLED = 'false'
  const f = await fixture({ disabled: true })
  try {
    assert.equal((await f.call('/config')).json().loginEnabled, false)
    assert.equal((await f.call('/me')).status, 404)
    assert.equal((await f.call('/auth/login')).status, 404)
    assert.equal((await f.call('/auth/logout', { body: {} })).status, 404)
    const headers = { 'X-Silver-Device': randomUUID() }, url = '/bars/' + seed.id + '/vote'
    assert.equal((await f.call(url, { body: { type: 'endorse' }, headers })).status, 200)
    assert.equal((await f.call(url, { body: { type: 'challenge' }, headers })).status, 409)
    assert.equal(f.calls.length, 0)
    assert.ok(!(await readdir(f.dir)).includes('auth'))
  } finally {
    await f.close()
    if (previous === undefined) delete process.env.ZHIHU_OAUTH_ENABLED
    else process.env.ZHIHU_OAUTH_ENABLED = previous
  }
})

test('callback cannot accept state arrays, duplicated pending cookies or cross-site login starts', async () => {
  const f = await fixture()
  try {
    assert.equal((await f.call('/auth/login', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).headers.location, '/?auth=failed')
    const start = await f.call('/auth/login'), pending = f.cookieOf(start, 'silver_login')
    assert.equal((await f.call('/auth/callback?code=x', { cookie: pending + '; ' + pending })).headers.location, '/?auth=failed')
    assert.equal((await f.call('/auth/callback?code=x&state=a&state=b', { cookie: pending })).headers.location, '/?auth=failed')
    assert.equal(f.calls.length, 0)
  } finally { await f.close() }
})
