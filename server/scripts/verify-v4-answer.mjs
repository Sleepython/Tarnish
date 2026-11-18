// 用户授权追溯补生成一次；只写 verification，不导入 Store 或生成缓存。
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import dotenv from 'dotenv'
import { buildMessages } from '../src/prompt.ts'
import { complete, modelConfig, validateContent } from '../src/llm.ts'

dotenv.config({ quiet: true })
const root = new URL('../../verification/', import.meta.url)
const path = new URL('v4-answer-retest.json', root)
const prior = JSON.parse(await readFile(new URL('magic-v4/追溯.json', root), 'utf8'))
const config = modelConfig()
assert.equal(config.provider, 'openai_compatible')
assert.equal(config.base, 'https://api.deepseek.com')
assert.equal(config.model, prior.model)
assert.ok(process.env.LLM_API_KEY)
const messages = buildMessages('追溯', 'zh', 'en', prior.citations)
assert.deepEqual(messages, prior.messages, '复用 v4 全部提示与摘录，不改 prompt')
const record = { word: '追溯', model: config.model, calls: 1, status: 'pending',
  createdAt: new Date().toISOString(), messages, citations: prior.citations }
// 排他创建尝试日志，防止再次调用；失败也不重试。
await writeFile(path, JSON.stringify(record), { flag: 'wx' })
const began = performance.now()
try {
  record.content = await complete(config, messages, null)
  record.elapsedMs = Math.round(performance.now() - began)
  await writeFile(path, JSON.stringify(record, null, 2))
  const parsed = JSON.parse(record.content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'))
  record.rawAnswerLength = Array.from(parsed.answer.replace(/\s/g, '')).length
  const check = validateContent(record.content, record.word, record.citations)
  record.zodPassed = check.valid
  if (!check.valid) throw Error(check.issues.join('；'))
  record.unknownIds = check.unknownIds
  assert.equal(check.unknownIds.length, 0)
  record.result = check.result
  record.finalAnswerLength = Array.from(check.result.answer.replace(/\s/g, '')).length
  record.status = 'complete'
} catch (error) { record.status = 'failed'; record.error = error.message; process.exitCode = 1 }
record.elapsedMs ??= Math.round(performance.now() - began)
await writeFile(path, JSON.stringify(record, null, 2) + '\n')
console.log(JSON.stringify({ status: record.status, zodPassed: record.zodPassed, calls: record.calls,
  rawAnswerLength: record.rawAnswerLength, finalAnswerLength: record.finalAnswerLength,
  elapsedMs: record.elapsedMs, unknownIds: record.unknownIds, magic: record.result?.magic, error: record.error }))
