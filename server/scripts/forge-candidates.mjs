// 本次两根银条的单次生成验收：只用已缓存的搜索，不降级、不重试。
// node --import tsx server/scripts/forge-candidates.mjs traduttore（或 气）
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { complete, modelConfig, validateContent } from '../src/llm.ts'
import { buildMessages } from '../src/prompt.ts'
import { mapZhihuSearch } from '../src/retrievers/zhihuSearch.ts'
import { displayCitation } from '../src/retrievers/types.ts'

const root = new URL('../../', import.meta.url)
dotenv.config({ path: fileURLToPath(new URL('.env', root)), quiet: true })

async function main() {
  const [word, ...extra] = process.argv.slice(2)
  const revision = word === 'traduttore' && extra.length === 1 && extra[0] === '--revision'
  if ((!revision && extra.length) || !['traduttore', '气'].includes(word)) throw Error('仅支持 traduttore [--revision] 或 气')
  const outputName = word + (revision ? '-v2' : '')
  const italian = word === 'traduttore'
  const sourceLang = italian ? 'other' : 'zh', targetLang = italian ? 'zh' : 'en'
  const config = modelConfig()
  if (config.provider !== 'openai_compatible' || config.model !== 'deepseek-flash'
    || config.base !== 'https://api.deepseek.com' || !process.env.LLM_API_KEY?.trim())
    throw Error('请在本地 .env 配置已批准的 DeepSeek 模型和 Key')
  const source = JSON.parse(await readFile(new URL('server/data/search-cache/' +
    (italian ? 'easter-traduttore-20261118.json' : 'easter-20261118.json'), root), 'utf8'))
  const query = italian ? '翻译即背叛 traduttore traditore' : '气 翻译 英文'
  const snapshot = italian ? source : source.report.find(row => row.query === query)
  if (snapshot?.query !== query) throw Error('缺少指定查询的原始检索缓存，已停止')
  const citations = mapZhihuSearch(italian ? snapshot.data : snapshot.raw, word)
    .sort((a, b) => b.score - a.score).slice(0, 5).map(row => row.citation)
  if (!citations.length) throw Error('检索缓存没有有效引用')
  const messages = buildMessages(word, sourceLang, targetLang, citations)
  if (italian) messages[1].content += '\n本次源语言“其他”具体指意大利语，输入词是 traduttore。'
  const cachePath = new URL('server/data/forge-cache/candidate-20261118-' + encodeURIComponent(outputName) + '.json', root)
  let record, calls = 0
  try { record = JSON.parse(await readFile(cachePath, 'utf8')) }
  catch (error) {
    if (error.code !== 'ENOENT') throw error
    record = { status: 'pending', word, query, provider: config.provider, model: config.model,
      source: sourceLang, target: targetLang, citations, createdAt: new Date().toISOString() }
    await writeFile(cachePath, JSON.stringify(record), { flag: 'wx' })
    const began = performance.now()
    calls++
    try {
      record.content = await complete(config, messages, null)
      const validation = validateContent(record.content, word, citations)
      if (!validation.valid) throw Error(validation.issues.join('；'))
      if (validation.unknownIds.length) throw Error('模型引用了不存在的摘录 ID')
      record.result = { ...validation.result, provider: config.model, frontLang: sourceLang, backLang: targetLang,
        citations: citations.map(displayCitation), id: randomUUID(), endorse: 0, challenge: 0, notes: [], createdAt: record.createdAt }
    } catch (error) { record.error = error.message }
    record.elapsedMs = Math.round(performance.now() - began)
    record.status = 'complete'
    await writeFile(cachePath, JSON.stringify(record, null, 2))
  }
  if (!record.result) throw Error('本次记录未成功，不自动重试：' + (record.error || record.status))
  const vaultPath = new URL('server/data/vault-cache.json', root)
  const vault = JSON.parse(await readFile(vaultPath, 'utf8'))
  if (!revision && !vault.some(bar => bar.id === record.result.id)) {
    vault.push(record.result)
    await writeFile(vaultPath, JSON.stringify(vault, null, 2) + '\n')
  }
  const out = new URL('verification/new-bars/', root)
  await mkdir(out, { recursive: true })
  await writeFile(new URL(encodeURIComponent(outputName) + '.json', out), JSON.stringify(record.result, null, 2) + '\n')
  console.log(JSON.stringify({ word, query, calls: { deepseek: calls, zhida: 0, search: 0 },
    elapsedMs: record.elapsedMs, zodPassed: true, result: record.result }))
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
