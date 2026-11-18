// 三个隔离候选各请求一次；只写验收文件，绝不调用 Store.save 或直答降级。
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import { buildMessages } from '../src/prompt.ts'
import { complete, modelConfig, validateContent } from '../src/llm.ts'
import { displayCitation } from '../src/retrievers/types.ts'

dotenv.config({ quiet: true })
const root = new URL('../../', import.meta.url)
const cache = new URL('server/data/forge-cache/', root)
const out = new URL('verification/magic-v3/', root)
const words = ['追溯', '推敲', '明白']
const pathFor = word => new URL('magic-v3-' + encodeURIComponent(word) + '.json', cache)
const cell = value => String(value ?? '—').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('|', '\\|').replace(/\r?\n/g, '<br>')

async function generate(input) {
  try {
    const saved = JSON.parse(await readFile(pathFor(input.word), 'utf8'))
    console.log(JSON.stringify({ word: input.word, reused: true, newCalls: 0, status: saved.status }))
    return saved
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  const config = modelConfig()
  if (config.provider !== 'openai_compatible' || config.model !== 'deepseek-flash'
    || config.base !== 'https://api.deepseek.com' || !process.env.LLM_API_KEY) throw Error('需要现有 DeepSeek 配置')
  const record = { ...input, createdAt: new Date().toISOString(), model: config.model, status: 'pending', calls: 1,
    messages: buildMessages(input.word, 'zh', 'en', input.citations) }
  await writeFile(pathFor(input.word), JSON.stringify(record), { flag: 'wx' })
  const began = performance.now()
  try {
    record.content = await complete(config, record.messages, null)
    record.elapsedMs = Math.round(performance.now() - began)
    // 收到正文先落盘；解析失败也保留，不再消耗一次调用。
    await writeFile(pathFor(input.word), JSON.stringify(record, null, 2))
    const check = validateContent(record.content, input.word, input.citations)
    record.zodPassed = check.valid
    record.unknownIds = check.valid ? check.unknownIds : []
    if (!check.valid) throw Error(check.issues.join('；'))
    if (check.unknownIds.length) throw Error('存在不真实的引用 ID')
    record.result = { ...check.result, frontLang: 'zh', backLang: 'en', provider: config.model,
      citations: input.citations.map(displayCitation), id: randomUUID(), createdAt: record.createdAt,
      endorse: 0, challenge: 0, notes: [] }
    record.magicLength = Array.from(check.result.magic).length
    record.status = 'complete'
  } catch (error) { record.status = 'failed'; record.error = error.message }
  record.elapsedMs ??= Math.round(performance.now() - began)
  await writeFile(pathFor(input.word), JSON.stringify(record, null, 2))
  console.log(JSON.stringify({ word: input.word, calls: 1, status: record.status, zodPassed: record.zodPassed,
    elapsedMs: record.elapsedMs, magic: record.result?.magic, magicLength: record.magicLength, error: record.error }))
  return record
}

async function report(records) {
  await mkdir(out, { recursive: true })
  const lines = ['# 魔法 v3：旧规则缓存与新规则候选', '',
    '2026-11-18。仅修改开发说明第 7 节的 magic 规则；cost、其他字段规则、模型配置和数据结构不变。三个词 zh→en，各请求 DeepSeek deepseek-flash 一次；无搜索、无直答、无自动重试。', '',
    '候选只保存在隔离的验收缓存和本目录，未写入 demo-cache、银库或云端 bars。旧版只读取已有结果，未为对照额外生成。旧记录缺失不代表旧规则效果更差；一次采样也不能证明新规则总能满足要求。', '']
  for (const r of records) {
    await writeFile(new URL(encodeURIComponent(r.word) + '.json', out), JSON.stringify(r, null, 2) + '\n')
    lines.push('## ' + r.word, '',
      `Zod：${r.zodPassed ?? false}；未知 cite：${JSON.stringify(r.unknownIds ?? [])}；新生成耗时：${r.elapsedMs} ms；magic 字数：${r.magicLength ?? '—'}。`, '',
      `摘录来源：${r.evidenceSource}（${r.citations.length} 条）。${r.old ? '旧版来自现有云端银条，原始生成耗时 ' + (r.oldElapsedMs ?? '未知') + ' ms。' : '本地与云端均未找到该词 zh→en 的旧版银条，不补调模型。'}`, '',
      '| 项目 | 旧规则（已有缓存） | 新规则（仅候选） |', '| --- | --- | --- |')
    const rows = [['back', r.old?.back, r.result?.back]]
    const layerText = layer => layer ? layer.meaning + '\n引用：' + (layer.cite.join(', ') || '[]') : '—'
    for (let i = 0; i < Math.max(r.old?.lost.length ?? 0, r.result?.lost.length ?? 0); i++)
      rows.push(['lost ' + (i + 1), layerText(r.old?.lost[i]), layerText(r.result?.lost[i])])
    for (const key of ['magic', 'cost', 'answer', 'confidence']) rows.push([key, r.old?.[key], r.result?.[key]])
    lines.push(...rows.map(row => '| ' + row.map(cell).join(' | ') + ' |'), '',
      `完整记录：[${r.word}.json](magic-v3/${r.word}.json)`, '', '### 送入模型的摘录', '')
    for (const c of r.citations) lines.push(`- [${c.id}] ${c.author} · [${c.question}](${c.url})`,
      '  > ' + c.context.replace(/\r?\n/g, '\n  > '), '')
    if (!r.citations.length) lines.push('无已有摘录，本次不额外搜索；模型自身分析应使用空 cite。', '')
    if (r.error) lines.push('本次失败，未重试：' + r.error, '')
  }
  const path = new URL('verification/magic-v3.md', root)
  let review = ''
  try { const previous = await readFile(path, 'utf8'); const index = previous.indexOf('\n## 人工审阅'); if (index >= 0) review = previous.slice(index) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  await writeFile(path, (lines.join('\n') + '\n' + review).replace(/[ \t]+$/gm, ''))
}

try {
  if (!['--run', '--report'].includes(process.argv[2]) || process.argv.length !== 3) throw Error('用法：node --import tsx server/scripts/magic-v3.mjs --run|--report')
  const protectedPaths = ['server/data/demo-cache.json', 'server/data/vault-cache.json']
  const before = await Promise.all(protectedPaths.map(p => readFile(new URL(p, root))))
  const inputs = JSON.parse(await readFile(new URL('magic-v3-baselines.json', cache), 'utf8'))
  const records = []
  for (const word of words) {
    const input = inputs.find(row => row.word === word)
    if (!input) throw Error('缺少已读取的基线：' + word)
    records.push(process.argv[2] === '--run' ? await generate(input) : JSON.parse(await readFile(pathFor(word), 'utf8')))
  }
  await report(records)
  for (let i = 0; i < protectedPaths.length; i++)
    if (!before[i].equals(await readFile(new URL(protectedPaths[i], root)))) throw Error('现有缓存被外部修改，请核查')
  console.log('演示与银库缓存未改变；三词验收报告已保存。')
} catch (error) { console.error(error.message); process.exitCode = 1 }
