// 固定三次候选验收：复用摘录，不检索、不降级、不自动重试、不修改演示缓存。
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import { randomUUID, createHash } from 'node:crypto'
import dotenv from 'dotenv'
import { complete, modelConfig, validateContent } from '../src/llm.ts'
import { buildMessages } from '../src/prompt.ts'

dotenv.config({ quiet: true })
const root = new URL('../../', import.meta.url)
const cache = new URL('server/data/forge-cache/', root)
const out = new URL('verification/magic-v2/', root)
const words = ['缘分', '捱', '居場所']
const demoPath = new URL('server/data/demo-cache.json', root)
const original = await readFile(demoPath, 'utf8')
const demos = JSON.parse(original)
const cell = text => String(text ?? '—').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('|', '\\|').replace(/\r?\n/g, '<br>')
const pathFor = word => new URL('magic-v2-' + encodeURIComponent(word) + '.json', cache)

async function generate(word) {
  if (!words.includes(word)) throw Error('仅支持缘分、捱、居場所，或 --report')
  const config = modelConfig()
  if (config.provider !== 'openai_compatible' || config.model !== 'deepseek-flash'
    || config.base !== 'https://api.deepseek.com' || !process.env.LLM_API_KEY) throw Error('需要现有 DeepSeek 配置')
  try {
    const previous = JSON.parse(await readFile(pathFor(word), 'utf8'))
    console.log(JSON.stringify({ word, calls: 0, status: previous.status, reused: true }))
    return
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  const old = demos.find(bar => bar.front === word)
  const candidates = []
  const sameIds = rows => JSON.stringify(rows.map(row => row.id).sort())
  for (const name of await readdir(cache)) {
    if (!name.endsWith('.json') || name.startsWith('magic-v2-')) continue
    const entry = JSON.parse(await readFile(new URL(name, cache), 'utf8'))
    const record = entry.data ?? entry
    if (record.result?.front === word && record.citations
      && sameIds(record.citations) === sameIds(old.citations)) candidates.push({ name, record })
  }
  candidates.sort((a, b) => b.record.result.createdAt.localeCompare(a.record.result.createdAt))
  const cached = candidates[0]
  if (!cached) throw Error('没有与当前版本引用 ID 相同的完整历史摘录，停止调用')
  const citations = cached.record.citations.map(row => ({ ...row, context: row.context || row.excerpt }))
  const messages = buildMessages(word, old.frontLang, old.backLang, citations)
  const record = { word, status: 'pending', calls: 1, createdAt: new Date().toISOString(),
    model: config.model, old, citations, sourceCache: cached.name, messages,
    demoHash: createHash('sha256').update(original).digest('hex') }
  await writeFile(pathFor(word), JSON.stringify(record), { flag: 'wx' })
  const start = performance.now()
  try {
    record.content = await complete(config, messages, null)
    record.elapsedMs = Math.round(performance.now() - start)
    await writeFile(pathFor(word), JSON.stringify(record, null, 2))
    const check = validateContent(record.content, word, citations)
    record.zodPassed = check.valid
    record.unknownIds = check.valid ? check.unknownIds : []
    if (!check.valid) throw Error(check.issues.join('；'))
    if (check.unknownIds.length) throw Error('引用了不存在的摘录 ID')
    record.result = { ...check.result, provider: config.model, frontLang: old.frontLang, backLang: old.backLang,
      citations: old.citations, id: randomUUID(), endorse: 0, challenge: 0, notes: [], createdAt: record.createdAt }
    record.magicLength = Array.from(record.result.magic).length
    record.status = 'complete'
  } catch (error) { record.error = error.message; record.status = 'failed' }
  record.elapsedMs ??= Math.round(performance.now() - start)
  await writeFile(pathFor(word), JSON.stringify(record, null, 2))
  console.log(JSON.stringify({ word, calls: 1, zodPassed: record.zodPassed, unknownIds: record.unknownIds,
    elapsedMs: record.elapsedMs, magicLength: record.magicLength, magic: record.result?.magic, error: record.error }))
}

async function report() {
  await mkdir(out, { recursive: true })
  const lines = ['# 魔法 v2：当前 A 版与新候选 B 版', '',
    '三词各请求 DeepSeek 一次；不调用直答或搜索。使用当前演示相同引用 ID 的历史摘录；缺少 context 的旧记录原样使用其 excerpt，不补写原文。失败和成功均缓存，重跑不自动重试。候选尚未写入 demo-cache.json。', '',
    '新规则只修改系统提示的世界观与 magic/cost 段；其他字段规则、模型设置与数据结构保持原样。模型通过结构校验不等于词义、词源及引用自动正确，逐层审阅见文末。', '']
  for (const word of words) {
    const record = JSON.parse(await readFile(pathFor(word), 'utf8'))
    const old = record.old, fresh = record.result
    lines.push('## ' + word, '', `DeepSeek 请求 1 次；耗时 ${record.elapsedMs} ms；Zod：${record.zodPassed}；未知 cite：${JSON.stringify(record.unknownIds)}；magic 字数：${record.magicLength ?? '—'}。`, '',
      '| 项目 | A：当前演示 | B：新候选（未启用） |', '| --- | --- | --- |')
    const rows = [['back', old.back, fresh?.back]]
    for (let i = 0; i < Math.max(old.lost.length, fresh?.lost.length || 0); i++) {
      const describe = layer => layer ? layer.meaning + '\n引用：' + (layer.cite.join(', ') || '无知乎出处') : '—'
      rows.push(['lost ' + (i + 1), describe(old.lost[i]), describe(fresh?.lost[i])])
    }
    for (const field of ['magic', 'cost', 'answer', 'confidence']) rows.push([field, old[field], fresh?.[field]])
    lines.push(...rows.map(row => '| ' + row.map(cell).join(' | ') + ' |'), '', '### 本次送入模型的摘录', '')
    for (const c of record.citations) lines.push(`- [${c.id}] ${c.author} · [${c.question}](${c.url})`,
      '  > ' + c.context.replace(/\r?\n/g, '\n  > '), '')
    if (fresh) {
      await writeFile(new URL(encodeURIComponent(word) + '.json', out), JSON.stringify(fresh, null, 2) + '\n')
      lines.push(`完整候选 JSON：[${word}.json](magic-v2/${word}.json)`, '')
    } else lines.push('本次失败，未重试：' + record.error, '', record.content || '无响应正文', '')
  }
  const reportPath = new URL('verification/magic-v2.md', root)
  let review = ''
  try {
    const previous = await readFile(reportPath, 'utf8')
    const marker = previous.indexOf('\n## 候选审阅')
    if (marker >= 0) review = previous.slice(marker)
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  await writeFile(reportPath, lines.join('\n') + '\n' + review)
}

try {
  const [word, ...extra] = process.argv.slice(2)
  if (extra.length) throw Error('用法：node --import tsx server/scripts/magic-v2.mjs 词|--report')
  if (word === '--report') await report()
  else await generate(word)
  if (await readFile(demoPath, 'utf8') !== original) throw Error('演示缓存发生外部变更，请核查')
} catch (error) { console.error(error.message); process.exitCode = 1 }
