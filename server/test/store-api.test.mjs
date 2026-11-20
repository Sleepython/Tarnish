import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import express from 'express'
import { createStore } from '../src/stores/index.ts'
import { createRoutes } from '../src/routes.ts'
import { listBars, forgeBar, voteBar, getBar } from '../../client/src/api.ts'

async function serve(store) {
  const app = express()
  app.use('/api', createRoutes(store))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port + '/api'
  return {
    close: () => new Promise(resolve => server.close(resolve)),
    call(path, body) {
      const args = ['--silent', '--show-error', '--noproxy', '*', '--max-time', '10', '--write-out', '\n%{http_code}']
      if (body !== undefined) args.push('-H', 'Content-Type: application/json', '-H', 'X-Silver-Device: ' + randomUUID(), '--data-binary', '@-')
      return new Promise((resolve, reject) => {
        const proc = execFile('curl', [...args, origin + path], (error, stdout) => {
          if (error) return reject(error)
          try {
            const split = stdout.lastIndexOf('\n')
            resolve({ code: Number(stdout.slice(split + 1)), data: JSON.parse(stdout.slice(0, split)) })
          } catch (e) { reject(e) }
        })
        proc.stdin.end(body === undefined ? undefined : JSON.stringify(body))
      })
    },
  }
}

test('browser 客户端按配置将投票留在本地，重复刻银保留票数', async () => {
  const values = new Map()
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    get length() { return values.size }, key: i => [...values.keys()][i],
    getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v),
  } })
  const oldFetch = globalThis.fetch
  globalThis.fetch = async url => {
    if (url === '/api/config') return Response.json({ store: 'browser', loginEnabled: false })
    if (url === '/api/bars') return Response.json([])
    assert.equal(url, '/api/forge')
    return Response.json({ id: 'test', front: '缘分', back: 'fate', frontLang: 'zh', backLang: 'en',
      answer: '本地缓存回答。', citations: [], endorse: 0, challenge: 0, notes: [], createdAt: new Date().toISOString() })
  }
  try {
    const input = { word: '缘分', sourceLang: 'zh', targetLang: 'en' }
    await forgeBar(input)
    await voteBar('test', { type: 'challenge', note: '本地说明' })
    assert.equal((await forgeBar(input)).challenge, 1)
    assert.deepEqual((await getBar('test')).notes, ['本地说明'])
    assert.equal((await listBars()).length, 1)
  } finally {
    globalThis.fetch = oldFetch
    if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage)
    else delete globalThis.localStorage
  }
})

for (const mode of ['file', 'browser']) {
  test('curl 验收 STORE=' + mode, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'silver-store-'))
    const root = pathToFileURL(dir + sep)
    const oldEnv = { ...process.env }, oldFetch = globalThis.fetch
    Object.assign(process.env, { STORE: mode, RETRIEVER: 'local', ZHIHU_ACCESS_SECRET: 'fixture',
      LLM_PROVIDER: 'zhida', LLM_MODEL: 'zhida-fast-1p5', LLM_BASE_URL: 'https://developer.zhihu.com/v1' })
    let calls = 0, limited = false
    globalThis.fetch = async (_url, req) => {
      calls++
      if (limited) return Response.json({ Code: 30001 })
      const { messages } = JSON.parse(req.body)
      const word = messages[1].content.includes('"word":"测试词"') ? '测试词' : '测试'
      const content = JSON.parse(messages[1].content).word ? {
        front: word, back: 'affinity', confidence: 'low', chosen_lost: [0,1],
        lost: [{ meaning: '语气', cite: [], tangibility: 'high' }, { meaning: '场景', cite: [], tangibility: 'mid' }].map(l=>({...l,retained:'完全丢失',gap:'测试理由'})), answer: '测试正文。'.repeat(70),
      } : { magic: '持银条让两人相遇。', selected: 0, selected_lost: 0,
        candidates: [0,0,1,1].map(lost_index => ({lost_index, who_needs_it: '思念亲人的旅者', magic: '持银条让两人相遇。' })) }
      return Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] })
    }
    const store = createStore(undefined, root)
    let http = await serve(store)
    try {
      assert.deepEqual((await http.call('/health')).data, { ok: true })
      delete process.env.KANSHAN_PROPS
      assert.deepEqual((await http.call('/config')).data, { store: mode, loginEnabled: false, liveMode: false, kanshanProps: true })
      process.env.KANSHAN_PROPS = 'false'
      assert.equal((await http.call('/config')).data.kanshanProps, false)
      process.env.KANSHAN_PROPS = 'true'
      assert.equal((await http.call('/config')).data.kanshanProps, true)
      assert.deepEqual((await http.call('/bars')).data, [])
      assert.equal((await http.call('/bars/missing')).code, 404)
      assert.equal((await http.call('/forge', { word: '缘分', sourceLang: 'zh', targetLang: 'zh' })).code, 400)
      const input = { word: '测试词', sourceLang: 'zh', targetLang: 'en' }
      const [first, second] = await Promise.all([http.call('/forge', input), http.call('/forge', input)])
      assert.equal(first.code, 200)
      const bar = first.data
      assert.doesNotMatch(JSON.stringify(bar),/who_needs_it|mirror|cost/)
      assert.ok(bar.citations.every(c => !('context' in c)))
      const search = await http.call('/search', { word: '缘分' })
      assert.ok(search.data.length && search.data.every(c => !('context' in c)))
      assert.equal(bar.id, second.data.id)
      assert.equal(calls, 2)
      assert.ok(bar.answer.endsWith('本条银条的魔法效果是：持银条让两人相遇。'))
      assert.equal((await http.call('/forge', input)).data.fromCache, true)
      const route = '/bars/' + bar.id
      assert.equal((await http.call(route + '/vote', { type: 'invalid' })).code, 400)
      if (mode === 'file') {
        const votes = await Promise.all([1, 2, 3].map(n => http.call(route + '/vote', { type: 'challenge', note: '备注' + n })))
        assert.ok(votes.every(v => v.code === 200))
        assert.equal((await http.call(route + '/vote', { type: 'endorse' })).data.endorse, 1)
        assert.equal((await http.call(route)).data.challenge, 3)
        assert.equal((await http.call('/forge', input)).data.notes.length, 3)
        const another = await http.call('/forge', { ...input, word: '测试' })
        assert.deepEqual((await http.call('/bars')).data.map(b => b.id), [another.data.id, bar.id])
        await http.close()
        http = await serve(createStore(undefined, root))
        assert.equal((await http.call(route)).data.challenge, 3)
        assert.equal((await http.call('/forge', input)).data.endorse, 1)
        const stale = { ...bar, id: '77777777-7777-4777-8777-777777777777', front: '过期',
          createdAt: new Date(Date.now() - 2 * 86400000).toISOString() }
        await store.save(stale)
        limited = true
        const fallback = await http.call('/forge', { ...input, word: '过期' })
        assert.equal(fallback.data.id, stale.id)
        assert.equal(fallback.data.fromCache, true)
      } else {
        assert.equal((await http.call(route + '/vote', { type: 'challenge' })).code, 409)
        assert.equal((await http.call(route)).code, 404)
        assert.deepEqual((await http.call('/bars')).data, [])
        assert.deepEqual(await readdir(dir), [])
        limited = true
      }
      const before = calls
      assert.equal((await http.call('/forge', { ...input, word: '限流' })).code, 502)
      assert.equal(calls, before + 1)
    } finally {
      await http.close()
      globalThis.fetch = oldFetch
      for (const key of Object.keys(process.env)) if (!(key in oldEnv)) delete process.env[key]
      Object.assign(process.env, oldEnv)
      await rm(dir, { recursive: true, force: true })
    }
  })
}
