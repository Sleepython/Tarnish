import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { once } from 'node:events'
import express from 'express'
import { createRoutes } from '../src/routes.ts'
import { FileStore } from '../src/stores/file.ts'
import { readVaultSeeds, findDemo } from '../src/demo.ts'
import { validateContent } from '../src/llm.ts'
import { BarService } from '../src/bar-service.ts'
import { BrowserStore } from '../src/stores/browser.ts'

test('选定演示版本无网络返回，serendipity 只在银库种子中', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('离线验证不得访问网络') })
  const seeds = await readVaultSeeds()
  const service = new BarService(new BrowserStore())
  for (const word of ['缘分', '捱', '居場所', 'traduttore', '气', '囫囵吞枣']) {
    const bar = seeds.find(row => row.front === word)
    const result = await service.forge({ word, sourceLang: bar.frontLang, targetLang: bar.backLang })
    assert.equal(result.id, bar.id)
    const originalBack = { 气: 'steam', 囫囵吞枣: 'to accept without thinking' }[word]
    assert.equal(result.provider, originalBack ? undefined : 'deepseek-flash')
    if (originalBack) {
      assert.equal(result.back, originalBack)
      assert.match(result.answer, /巴别塔/)
    }
    assert.equal(result.fromCache, true)
    const validation = validateContent(JSON.stringify(bar), word, bar.citations)
    assert.ok(validation.valid)
    assert.deepEqual(validation.unknownIds, [])
    assert.ok(bar.citations.every(row => !('context' in row)))
  }
  assert.equal(await findDemo({ word: 'serendipity', sourceLang: 'en', targetLang: 'zh' }), undefined)
  assert.equal(seeds.filter(row => row.front === 'serendipity').length, 1)
})

test('银库包含种子，旧版同词不重复展示，种子投票经 Store 保留', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'silver-seeds-'))
  const store = new FileStore(pathToFileURL(dir + sep))
  const seeds = await readVaultSeeds()
  await store.save({ ...seeds[0], id: '99999999-9999-4999-8999-999999999999' })
  const app = express()
  app.use('/api', createRoutes(store, seeds))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  try {
    const rows = await (await fetch(base + '/bars')).json()
    assert.equal(rows.length, seeds.length)
    assert.ok(rows.some(bar => bar.front === 'serendipity'))
    const id = seeds[0].id
    const voted = await (await fetch(base + '/bars/' + id + '/vote', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Silver-Device': '11111111-1111-4111-8111-111111111111' }, body: JSON.stringify({ type: 'endorse' }),
    })).json()
    assert.equal(voted.endorse, 1)
    assert.equal((await (await fetch(base + '/bars/' + id)).json()).endorse, 1)
    assert.equal((await store.getBar(id)).endorse, 1)
  } finally {
    await new Promise(resolve => server.close(resolve))
    await rm(dir, { recursive: true, force: true })
  }
})

test('三根 C 版保持选版，多次替换链的旧版仍可按 ID 回读且不重复展示', async () => {
  const archive = JSON.parse(await readFile(new URL('../data/vault-archive.json', import.meta.url), 'utf8'))
  const seeds = await readVaultSeeds()
  const store = new BrowserStore()
  const app = express().use('/api', createRoutes(store, seeds))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  try {
    const rows = await (await fetch(base + '/bars')).json()
    const byOldId = new Map(archive.map(row => [row.bar.id, row]))
    for (const {bar, replacedBy} of archive) {
      let currentId = replacedBy
      const visited = new Set([bar.id])
      while (byOldId.has(currentId)) {
        assert.ok(!visited.has(currentId), '归档替换链不能成环')
        visited.add(currentId)
        currentId = byOldId.get(currentId).replacedBy
      }
      const candidate = seeds.find(row => row.id === currentId)
      assert.ok(candidate)
      if (['追溯','依赖','诗歌'].includes(bar.front)) {
        const selected = JSON.parse(await readFile(new URL('../../verification/vault-regen-v2/' + bar.front + '.json', import.meta.url), 'utf8')).candidate
        assert.equal(replacedBy, selected.id)
        assert.deepEqual(candidate, selected)
      }
      assert.equal(rows.filter(row => row.front === bar.front).length, 1)
      assert.equal(rows.find(row => row.front === bar.front).id, currentId)
      const old = await (await fetch(base + '/bars/' + bar.id)).json()
      assert.equal(old.id, bar.id)
      assert.equal(old.magic, bar.magic)
      assert.equal(await store.getBar(bar.id), undefined)
    }
  } finally { await new Promise(resolve => server.close(resolve)) }
})
