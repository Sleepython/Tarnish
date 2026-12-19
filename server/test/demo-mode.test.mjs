import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ZhihuError } from '../src/zhihu/client.ts'
import { BarService } from '../src/bar-service.ts'
import { BrowserStore } from '../src/stores/browser.ts'
import { DemoCacheMiss, readVaultSeeds } from '../src/demo.ts'
import { cacheDemo } from '../src/cache-demo.ts'

test('DEMO_MODE 断网下演示词一秒内返回；未准备的词不访问网络', async t => {
  const old = { ...process.env }
  process.env.DEMO_MODE = 'true'
  process.env.LLM_PROVIDER = 'invalid-offline-config'
  t.mock.method(globalThis, 'fetch', () => { throw Error('禁止网络') })
  try {
    const service = new BarService(new BrowserStore())
    for (const row of (await readVaultSeeds()).filter(b => ['缘分', '捱', '居場所'].includes(b.front))) {
      const started = performance.now()
      const bar = await service.forge({ word: row.front, sourceLang: row.frontLang, targetLang: row.backLang })
      assert.ok(performance.now() - started < 1000)
      assert.equal(bar.id, row.id)
      assert.equal(bar.cacheReason, 'demo')
      assert.equal(bar.fromCache, true)
    }
    await assert.rejects(service.forge({ word: '未准备的词', sourceLang: 'zh', targetLang: 'en' }), DemoCacheMiss)
  } finally { process.env = old }
})

test('超时后备用也失败与 30001 均返回旧缓存并报告原因', async t => {
  const old = { ...process.env }
  Object.assign(process.env, { DEMO_MODE: 'false', RETRIEVER: 'local', LLM_PROVIDER: 'openai_compatible',
    LLM_MODEL: 'deepseek-flash', LLM_BASE_URL: 'https://api.deepseek.com', LLM_API_KEY: 'fixture',
    ZHIHU_ACCESS_SECRET: 'fixture', FALLBACK_PROVIDER: 'zhida', FORGE_DAILY_LIMIT: '100',
    FALLBACK_LLM_MODEL:'mimo-v2.6-pro',FALLBACK_LLM_BASE_URL:'https://api.xiaomimimo.com/v1',FALLBACK_LLM_API_KEY:'fixture' })
  try {
    for (const scenario of ['timeout', 'upstream-error', 'rate-limit']) {
      const store = new BrowserStore()
      const previous = { ...(await readVaultSeeds())[0], front: '旧缓存测试', createdAt: '2020-01-01T00:00:00.000Z' }
      store.findLatest = async () => previous
      let calls = 0
      const mock = t.mock.method(globalThis, 'fetch', async url => {
        calls++
        if (scenario === 'timeout') throw new DOMException('timeout', 'TimeoutError')
        assert.ok(!String(url).includes('zhihu'))
        return new Response('', { status: 503 })
      })
      const service = new BarService(store)
      if(scenario==='rate-limit') service.retrieval.retriever.search=async()=>{throw new ZhihuError('fixture limit',true)}
      const result = await service.forge({ word: previous.front, sourceLang: 'zh', targetLang: 'en' })
      assert.equal(result.id, previous.id)
      assert.equal(result.fromCache, true)
      assert.equal(result.cacheReason, scenario)
      assert.equal(calls, scenario==='rate-limit'?0:2)
      mock.mock.restore()
    }
  } finally { process.env = old }
})

test('缓存导入按词和语言对替换，保留完整银条并拒绝错误引用', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'silver-demo-import-'))
  const root = pathToFileURL(dir + sep)
  try {
    await writeFile(new URL('demo-cache.json', root), '[]')
    const bar = JSON.parse(await readFile(new URL('./fixtures/public-bar.json', import.meta.url), 'utf8'))
    await writeFile(new URL('vault-cache.json', root), JSON.stringify([bar]))
    const input = { word: bar.front, sourceLang: bar.frontLang, targetLang: bar.backLang }
    await cacheDemo(input, bar, root)
    assert.equal(JSON.parse(await readFile(new URL('demo-cache.json', root), 'utf8'))[0].id, bar.id)
    assert.deepEqual(JSON.parse(await readFile(new URL('vault-cache.json', root), 'utf8')), [])
    const bad = structuredClone(bar)
    bad.lost[0].cite = ['invented']
    await assert.rejects(cacheDemo(input, bad, root), /引用 ID/)
    await assert.rejects(cacheDemo({ ...input, word: '不匹配' }, bar, root), /不一致/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
