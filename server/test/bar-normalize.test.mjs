import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { normalizeBar, cleanAnswer, sourceAliases } from '../src/bar-normalize.ts'
import { FileStore } from '../src/stores/file.ts'
import { readVaultSeeds, findDemo } from '../src/demo.ts'
import { CloudBaseStore } from '../src/stores/cloudbase.ts'
import { readLocalBar } from '../../client/src/lib/localVotes.ts'
import { validateContent } from '../src/llm.ts'
import { forgeInput } from '../src/generation.ts'

test('清理字段元信息句，不删正常段落；占位作者与清理幂等', () => {
  const text = '正常结论。confidence 取 mid，因原文不足。@接口未提供作者名 提到该词。\n无标点标题\n这里的 JSON 字段格式如下。cite 为 []；back 字段填一个词。magic：效果。\n真正的魔法与代价依然保留。'
  const clean = cleanAnswer(text)
  assert.equal(clean, '正常结论。知乎用户 提到该词。\n无标点标题\n\n真正的魔法与代价依然保留。')
  assert.equal(cleanAnswer(clean), clean)
  assert.equal(cleanAnswer('@知乎用户075TvT 提到……'), '@知乎用户075TvT 提到……')
})
test('演示语言迁移与 old other 请求兼容，无模型调用', async () => {
  assert.deepEqual(sourceAliases({ word: 'constructor', sourceLang: 'other', targetLang: 'zh' }), ['other'])
  for (const [word, lang] of [['居場所', 'ja'], ['traduttore', 'it']]) {
    const old = await findDemo({ word, sourceLang: 'other', targetLang: 'zh' })
    const current = await findDemo({ word, sourceLang: lang, targetLang: 'zh' })
    assert.equal(old.id, current.id)
    assert.equal(current.frontLang, lang)
    assert.equal(forgeInput.parse({ word, sourceLang: 'other', targetLang: 'zh' }).sourceLang, lang)
    assert.deepEqual(sourceAliases({ word, sourceLang: lang, targetLang: 'zh' }), [lang, 'other'])
  }
})

test('云 Store 和浏览器旧缓存读取同样清理并迁移', async () => {
  const seed = (await readVaultSeeds()).find(b => b.front === 'traduttore')
  const old = { ...seed, frontLang: 'other', answer: seed.answer + '\nconfidence 是 high。',
    citations: seed.citations.map(c => ({ ...c, author: '接口未提供作者名' })) }
  const requestedLanguages = []
  const db = { collection() { return {
    doc: () => ({ get: async () => ({ data: [old] }) }),
    where(filter) {
      requestedLanguages.push(filter.frontLang)
      return { orderBy() { return this }, limit() { return this }, get: async () => ({ data: filter.frontLang === 'other' ? [old] : [] }) }
    },
  } } }
  const store = new CloudBaseStore(db)
  assert.equal((await store.getBar(seed.id)).frontLang, 'it')
  const found = await store.findLatest({ word: 'traduttore', sourceLang: 'it', targetLang: 'zh' })
  assert.equal(found.id, seed.id)
  assert.deepEqual(requestedLanguages, ['it', 'other'])
  assert.doesNotMatch(found.answer, /confidence/)
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => JSON.stringify(old) } })
  try { assert.deepEqual(readLocalBar(seed.id), normalizeBar(old)) }
  finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
  }
})
test('新生成在校验前清理 answer 元信息且保留固定魔法结尾', async () => {
  const bar = (await readVaultSeeds())[0]
  const result = validateContent(JSON.stringify({ ...bar, answer: bar.answer + '\nconfidence 取 mid。' }), bar.front, bar.citations)
  assert.equal(result.valid, true)
  assert.doesNotMatch(result.result.answer, /confidence/)
  assert.ok(result.result.answer.endsWith('本条银条的魔法效果是：' + bar.magic))
})
test('旧文件读时清理，保留 ID、投票、引用 ID 与迁移前后查找', async () => {
  const root = await mkdtemp(join(tmpdir(), 'silver-normalize-'))
  const bar = (await readVaultSeeds()).find(b => b.front === '居場所')
  const old = { ...bar, frontLang: 'other', answer: '原文。confidence 是 low。@接口未提供作者名 提到……', endorse: 7,
    citations: bar.citations.map(c => ({ ...c, author: '接口未提供作者名' })) }
  try {
    await mkdir(join(root, 'bars'))
    await writeFile(join(root, 'bars', bar.id + '.json'), JSON.stringify(old))
    const store = new FileStore(pathToFileURL(root + sep))
    const fresh = await store.getBar(bar.id)
    assert.equal(fresh.frontLang, 'ja')
    assert.equal(fresh.endorse, 7)
    assert.equal(fresh.answer, '原文。知乎用户 提到……')
    assert.ok(fresh.citations.every(c => c.author === '知乎用户'))
    assert.deepEqual(fresh.citations.map(c => c.id), old.citations.map(c => c.id))
    assert.deepEqual(normalizeBar(fresh), fresh)
    for (const sourceLang of ['other', 'ja']) assert.equal((await store.findLatest({ word: '居場所', sourceLang, targetLang: 'zh' })).id, bar.id)
    assert.equal(JSON.parse(await readFile(join(root, 'bars', bar.id + '.json'), 'utf8')).frontLang, 'other')
  } finally { await rm(root, { recursive: true, force: true }) }
})
