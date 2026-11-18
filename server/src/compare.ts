import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { forgeInput } from './generation.js'
import { buildMessages, magicPrompt } from './prompt.js'
import { twoRound } from './two-round.js'
import { modelConfig, validateContent } from './llm.js'
import { ZhihuClient } from './zhihu/client.js'
import { MemoryCache } from './stores/browser.js'
import type { SilverBar } from './stores/types.js'
import type { RetrievedCitation } from './retrievers/types.js'

interface Snapshot {
  provider: string
  model: string
  result: SilverBar
  citations: RetrievedCitation[]
  elapsedMs: number
  attempts: { zodPassed?: boolean; elapsedMs: number }[]
}
interface Comparison {
  status: 'pending' | 'complete'
  model: string
  elapsedMs: number
  content?: string
  error?: string
}
const dataRoot = new URL('../data/forge-cache/', import.meta.url)
const escapeCell = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')
const single = (word: string) => !/[\/／、;；\n]|\bor\b/i.test(word)

async function main() {
  dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true })
  const [word, sourceLang, targetLang, ...extra] = process.argv.slice(2)
  if (extra.length) throw new Error('用法：npm run compare -- 词 源语言 目标语言')
  const input = forgeInput.parse({ word, sourceLang, targetLang })
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(word)) throw new Error('词语包含文件名不支持的字符')
  const config = modelConfig()
  if (config.provider !== 'openai_compatible') throw new Error('compare 需要 LLM_PROVIDER=openai_compatible')
  if (!process.env.LLM_API_KEY?.trim()) throw new Error('请先在本地 .env 填写 LLM_API_KEY')
  const snapshots: Snapshot[] = []
  for (const name of await readdir(dataRoot)) {
    if (!name.endsWith('.json')) continue
    const entry = JSON.parse(await readFile(new URL(name, dataRoot), 'utf8'))
    const record = entry.data ?? entry
    if (record.provider === 'zhida' && record.result?.front === word
      && record.result.frontLang === input.sourceLang && record.result.backLang === input.targetLang) snapshots.push(record)
  }
  snapshots.sort((a, b) => b.result.createdAt.localeCompare(a.result.createdAt))
  const cached = snapshots[0]
  if (!cached) throw new Error('没有该词和语言对的成功直答缓存，已停止，未调用任何模型')
  const citations = cached.citations.map(citation => ({ ...citation, context: citation.context || citation.excerpt }))
  const messages = buildMessages(word, input.sourceLang, input.targetLang, citations)
  const key = createHash('sha256').update(JSON.stringify([config, input, cached.result.id, messages, magicPrompt])).digest('hex')
  const path = new URL('compare-' + key + '.json', dataRoot)
  let comparison: Comparison
  let calls = 0
  try { comparison = JSON.parse(await readFile(path, 'utf8')) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    comparison = { status: 'pending', model: config.model, elapsedMs: 0 }
    // 排他创建可阻止同时运行和异常退出后的重复计费。
    await writeFile(path, JSON.stringify(comparison), { flag: 'wx' })
    const started = performance.now()
    try {
      const generated = await twoRound(config, word, input.sourceLang, input.targetLang, citations, new ZhihuClient('', new MemoryCache()), () => { calls++ })
      comparison.content = JSON.stringify(generated.result)
    } catch (error) {
      comparison.error = error instanceof Error ? error.message : '调用失败'
    }
    comparison.elapsedMs = Math.round(performance.now() - started)
    comparison.status = 'complete'
    await writeFile(path, JSON.stringify(comparison, null, 2))
  }
  const oldValidation = validateContent(JSON.stringify(cached.result), word, citations)
  const newValidation = validateContent(comparison.content || '', word, citations)
  const fresh = newValidation.valid ? newValidation.result : undefined
  const oldTime = [...cached.attempts].reverse().find(attempt => attempt.zodPassed)?.elapsedMs ?? cached.elapsedMs
  const rows: string[][] = [
    ['模型', cached.model + '（历史缓存）', config.model],
    ['JSON / Zod', String(oldValidation.valid), String(newValidation.valid)],
    ['back', cached.result.back, fresh?.back || '无有效结果'],
    ['单一译词（分隔符检查）', String(single(cached.result.back)), fresh ? String(single(fresh.back)) : '无法判断'],
    ['模型耗时', oldTime + ' ms（历史记录）', comparison.elapsedMs + ' ms'],
  ]
  function layerText(layer?: SilverBar['lost'][number]) {
    if (!layer) return '—'
    const evidence = layer.cite.map(id => {
      const citation = citations.find(row => row.id === id)
      return citation ? '[' + id + '] ' + citation.author + ' · ' + citation.question + '\n' + citation.context + '\n' + citation.url
        : '[' + id + '] 缺失'
    })
    return layer.meaning + '\n\n' + (evidence.join('\n\n') || '补充说明（无知乎出处）')
  }
  for (let index = 0; index < Math.max(cached.result.lost.length, fresh?.lost.length || 0); index++)
    rows.push(['lost ' + (index + 1) + ' 与引用原文', layerText(cached.result.lost[index]), layerText(fresh?.lost[index])])
  for (const field of ['magic', 'cost', 'answer'] as const)
    rows.push([field, cached.result[field], fresh?.[field] || '—'])
  rows.push(['引用 ID 校验', oldValidation.valid ? JSON.stringify(oldValidation.unknownIds) : '无法校验',
    newValidation.valid ? JSON.stringify(newValidation.unknownIds) : '无法校验'])
  const directory = new URL('../../verification/compare/', import.meta.url)
  await mkdir(directory, { recursive: true })
  const reportPath = new URL(encodeURIComponent(word) + '.md', directory)
  let review = ''
  try {
    const previous = await readFile(reportPath, 'utf8')
    const marker = previous.indexOf('\n## 人工逐层核对')
    if (marker >= 0 && previous.includes('样本校验标识：' + key)) review = previous.slice(marker)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const report = [
    '# ' + word + ' 模型对比',
    '',
    '直答取最近的成功历史样本，DeepSeek 使用相同引用与当前提示词。旧记录没有 context 时原样使用当时的 excerpt。两边生成时间与提示词版本可能不同。',
    '',
    '直答样本 ID：' + cached.result.id + '。历史时间：' + cached.result.createdAt + '。',
    '样本校验标识：' + key,
    '',
    '本次运行新增 DeepSeek 请求 ' + calls + ' 次，直答请求 0 次。本次对比样本成功时累计 DeepSeek 请求 2 次。失败结果也缓存，重跑不会自动重试。引用的语义支撑需结合下面原文人工核对。',
    '',
    '| 项目 | 直答 | DeepSeek |', '| --- | --- | --- |',
    ...rows.map(row => '| ' + row.map(escapeCell).join(' | ') + ' |'),
    '',
    ...(newValidation.valid ? [] : ['## 本次生成未通过', '', comparison.error || comparison.status,
      '', newValidation.issues.join('\n'), '', '原始响应', '', comparison.content || '无响应正文']),
  ].join('\n')
  await writeFile(reportPath, report + '\n' + review)
  console.log(JSON.stringify({ word, calls: { deepseek: calls, zhida: 0 }, zhida: {
    jsonPassed: oldValidation.valid, back: cached.result.back, single: single(cached.result.back), elapsedMs: oldTime,
  }, deepseek: { jsonPassed: newValidation.valid, back: fresh?.back, single: fresh ? single(fresh.back) : null,
    elapsedMs: comparison.elapsedMs, error: comparison.error }, report: 'verification/compare/' + word + '.md' }))
}

main().catch(error => { console.error(error instanceof Error ? error.message : '对比失败'); process.exitCode = 1 })
