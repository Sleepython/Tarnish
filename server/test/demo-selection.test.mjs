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

test('公开版空归档下，当前银条可读、旧 ID 返回 404', async () => {
  assert.deepEqual(JSON.parse(await readFile(new URL('../data/vault-archive.json', import.meta.url), 'utf8')), [])
  const seeds = await readVaultSeeds()
  const server = express().use('/api', createRoutes(new BrowserStore(), seeds)).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  try {
    assert.equal((await (await fetch(base + '/bars')).json()).length, seeds.length)
    for (const seed of seeds) assert.equal((await (await fetch(base + '/bars/' + seed.id)).json()).id, seed.id)
    assert.equal((await fetch(base + '/bars/00000000-0000-4000-8000-000000000000')).status, 404)
  } finally { await new Promise(resolve => server.close(resolve)) }
})

test('合成小样本验证多次替换链：旧 ID 可回读、不进列表、不写 Store', async t => {
  // Only the archive read is replaced in this isolated test process; no data file is edited.
  const fs = (await import('node:fs/promises')).default
  const { syncBuiltinESMExports } = await import('node:module')
  const read = fs.readFile
  const current = JSON.parse(await read(new URL('./fixtures/public-bar.json', import.meta.url), 'utf8'))
  const first = { ...current, id: '22222222-2222-4222-8222-222222222222', magic: '旧测试一' }
  const second = { ...current, id: '33333333-3333-4333-8333-333333333333', magic: '旧测试二' }
  const archive = [{ bar: first, replacedBy: second.id }, { bar: second, replacedBy: current.id }]
  const mock = t.mock.method(fs, 'readFile', async (path, ...args) =>
    String(path).endsWith('/data/vault-archive.json') ? JSON.stringify(archive) : read(path, ...args))
  syncBuiltinESMExports()
  const store = new BrowserStore()
  const server = express().use('/api', createRoutes(store, [current])).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  try {
    const rows = await (await fetch(base + '/bars')).json()
    assert.deepEqual(rows.map(row => row.id), [current.id])
    const byOldId = new Map(archive.map(row => [row.bar.id, row]))
    for (const { bar, replacedBy } of archive) {
      let currentId = replacedBy
      const visited = new Set([bar.id])
      while (byOldId.has(currentId)) {
        assert.ok(!visited.has(currentId))
        visited.add(currentId)
        currentId = byOldId.get(currentId).replacedBy
      }
      assert.equal(currentId, current.id)
      const result = await (await fetch(base + '/bars/' + bar.id)).json()
      assert.equal(result.id, bar.id)
      assert.equal(result.magic, bar.magic)
      assert.equal(await store.getBar(bar.id), undefined)
    }
  } finally {
    await new Promise(resolve => server.close(resolve))
    mock.mock.restore()
    syncBuiltinESMExports()
  }
})
