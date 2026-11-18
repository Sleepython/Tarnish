// 仅写 verification 验收记录；不导入 Store，不写任何业务缓存，不重试或降级。
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, access } from 'node:fs/promises'
import dotenv from 'dotenv'
import { buildMessages } from '../src/prompt.ts'
import { complete, modelConfig, validateContent } from '../src/llm.ts'

dotenv.config({ quiet: true })
const root = new URL('../../verification/', import.meta.url)
const out = new URL('magic-v4/', root)
const words = ['追溯', '推敲', '明白']
const pathFor = word => new URL(encodeURIComponent(word) + '.json', out)
const escape = value => String(value ?? '—').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('|', '\\|').replace(/\r?\n/g, '<br>')
const outsideMagic = text => text.replace(/^magic .*$/m, '[magic rules]')
function candidate(record) {
  if (record.result) return record.result
  try { return JSON.parse(record.content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')) }
  catch { return undefined }
}

async function main() {
  const mode = process.argv[2]
  if (!['--run', '--report'].includes(mode) || process.argv.length !== 3) throw Error('用法：node --import tsx server/scripts/magic-v4.mjs --run|--report')
  const config = modelConfig()
  assert.equal(config.provider, 'openai_compatible'); assert.equal(config.model, 'deepseek-flash')
  assert.equal(config.base, 'https://api.deepseek.com')
  const inputs = []
  for (const word of words) {
    const v3 = JSON.parse(await readFile(new URL('magic-v3/' + encodeURIComponent(word) + '.json', root), 'utf8'))
    const messages = buildMessages(word, 'zh', 'en', v3.citations)
    assert.equal(config.model, v3.model)
    assert.equal(messages[1].content, v3.messages[1].content, '语言、摘录及用户提示须与 v3 完全相同')
    assert.equal(outsideMagic(messages[0].content), outsideMagic(v3.messages[0].content), '只能修改 magic 段')
    assert.equal(messages[0].content.match(/cost 一句话[^。]*。/u)[0], v3.messages[0].content.match(/cost 一句话[^。]*。/u)[0])
    if (mode === '--run') {
      try { await access(pathFor(word)); throw Error('已有验收尝试记录，拒绝重复生成：' + word) }
      catch (error) { if (error.code !== 'ENOENT') throw error }
    }
    inputs.push({ word, v3, messages })
  }
  await mkdir(out, { recursive: true })
  const records = []
  for (const { word, v3, messages } of inputs) {
    if (mode === '--report') { records.push(JSON.parse(await readFile(pathFor(word), 'utf8'))); continue }
    const record = { word, source: 'zh', target: 'en', model: config.model, status: 'pending', calls: 1,
      createdAt: new Date().toISOString(), messages, citations: v3.citations }
    // 排他创建验收日志；未知结果也禁止再扣一次，不作为业务可读取的缓存。
    await writeFile(pathFor(word), JSON.stringify(record), { flag: 'wx' })
    const began = performance.now()
    try {
      record.content = await complete(config, messages, null)
      record.elapsedMs = Math.round(performance.now() - began)
      await writeFile(pathFor(word), JSON.stringify(record, null, 2))
      const check = validateContent(record.content, word, record.citations)
      record.zodPassed = check.valid
      record.unknownIds = check.valid ? check.unknownIds : []
      if (!check.valid) throw Error(check.issues.join('；'))
      if (check.unknownIds.length) throw Error('存在未知 cite')
      record.result = check.result
      record.magicLength = Array.from(check.result.magic).length
      record.status = 'complete'
    } catch (error) { record.status = 'failed'; record.error = error.message }
    record.elapsedMs ??= Math.round(performance.now() - began)
    await writeFile(pathFor(word), JSON.stringify(record, null, 2) + '\n')
    records.push(record)
    console.log(JSON.stringify({ word, calls: 1, status: record.status, zodPassed: record.zodPassed,
      elapsedMs: record.elapsedMs, magicLength: record.magicLength, magic: record.result?.magic, error: record.error }))
  }
  const lines = ['# 魔法 v4：与 v3 并排比较', '',
    '2026-11-18。仅修改 magic 规则，逐字采用开发说明第 7 节最新版；cost 与其他提示保持不变。复用 v3 的同一批摘录（追溯 5 条、推敲 0 条、明白 5 条），预检断言语言、用户提示、摘录和 magic 以外的系统提示均一致。', '',
    '三个词各调用 DeepSeek deepseek-flash 一次，temperature=0.7、JSON 模式；无重试、无降级、无搜索或直答。结果仅写入 verification 验收文档及原始记录，不写任何业务缓存、不保存新银条、不替换旧银条，未部署。一次采样不能证明规则在其他词上始终有效。', '']
  for (const record of records) {
    const old = inputs.find(row => row.word === record.word).v3
    const fresh = candidate(record)
    const known = new Set(record.citations.map(row => row.id))
    const unknownIds = fresh?.lost ? [...new Set(fresh.lost.flatMap(layer => layer.cite).filter(id => !known.has(id)))] : undefined
    lines.push('## ' + record.word, '',
      `v3 / v4 耗时：${old.elapsedMs} / ${record.elapsedMs} ms；Zod：${old.zodPassed} / ${record.zodPassed ?? false}；magic 字数：${old.magicLength} / ${fresh?.magic ? Array.from(fresh.magic).length : '—'}；v4 原始引用逐项核对的未知 cite：${JSON.stringify(unknownIds ?? '未取得可检查内容')}。`, '',
      ...(record.status === 'failed' ? ['**v4 未通过校验，下表仅展示原始 JSON 候选，不是合格 SilverBar，未修补或重试。**', ''] : []),
      '| 项目 | v3 | v4 |', '| --- | --- | --- |')
    const rows = [['back', old.result?.back, fresh?.back]]
    const layer = value => value ? value.meaning + '\n引用：' + (value.cite.join(', ') || '[]') : '—'
    for (let i = 0; i < Math.max(old.result?.lost.length ?? 0, fresh?.lost.length ?? 0); i++)
      rows.push(['lost ' + (i + 1), layer(old.result?.lost[i]), layer(fresh?.lost[i])])
    for (const key of ['magic', 'cost', 'answer', 'confidence']) rows.push([key, old.result?.[key], fresh?.[key]])
    lines.push(...rows.map(row => '| ' + row.map(escape).join(' | ') + ' |'), '',
      `原始请求、响应和摘录：[${record.word}.json](magic-v4/${record.word}.json)`, '')
    if (record.error) lines.push('本次失败且未重试：' + record.error, '')
  }
  const reportPath = new URL('magic-v4.md', root)
  let review = ''
  try { const old = await readFile(reportPath, 'utf8'); const index = old.indexOf('\n## 人工审阅'); if (index >= 0) review = old.slice(index) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  await writeFile(reportPath, (lines.join('\n') + '\n' + review).replace(/[ \t]+$/gm, ''))
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
