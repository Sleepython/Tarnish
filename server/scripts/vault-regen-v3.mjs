// 授权验收专用：只读历史引用；不走检索、降级或 Store，结果仅写 verification。
import fs from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import dotenv from 'dotenv'
import { modelConfig } from '../src/llm.ts'
import { twoRound } from '../src/two-round.ts'
import { displayCitation } from '../src/retrievers/types.ts'

dotenv.config({ quiet: true })
const manifest = JSON.parse(fs.readFileSync('verification/vault-regen/inputs.json', 'utf8'))
const words = ['曙光','嫁娶','撒娇','承认','回溯','行至水穷处','时间','ditto','雾霭','气','serendipity']
manifest.inputs = words.map(word => { const input = manifest.inputs.find(row => row.word === word); if (!input) throw Error('缺少引用：' + word); return input })
const directory = 'verification/vault-regen-v3'
fs.mkdirSync(directory, { recursive: true })
const config = modelConfig()
if (config.provider !== 'openai_compatible' || config.model !== 'deepseek-flash' || config.base !== 'https://api.deepseek.com') throw Error('模型配置不符')
const protectedPaths = ['server/data/demo-cache.json', 'server/data/vault-cache.json', 'server/data/vault-archive.json', 'verification/demo-ask-warm.json', 'verification/demo-ask-repair.json']
const fingerprints = () => protectedPaths.map(path => ({ path, sha256: createHash('sha256').update(fs.readFileSync(path)).digest('hex') }))
const before = fingerprints()
fs.writeFileSync(`${directory}/run-config.json`, JSON.stringify({config, protectedFiles: before, words, startedAt: new Date().toISOString()}, null, 2) + '\n', {flag: 'wx'})
for (const input of manifest.inputs) {
  if (fs.existsSync(`${directory}/${input.word}.json`)) throw Error('验收文件已存在，禁止自动重跑：' + input.word)
  if (input.citations.some(c => !c.context)) throw Error('缺少历史 context')
}
let total = 0, retryCalls = 0, current
const fetchOriginal = globalThis.fetch
globalThis.fetch = async (url, options) => {
  if (url !== 'https://api.deepseek.com/chat/completions' || options?.method !== 'POST') throw Error('未授权的网络请求已阻止')
  total++; current.calls++
  return fetchOriginal(url, options)
}
for (const input of manifest.inputs) {
  const path = `${directory}/${input.word}.json`
  current = { word: input.word, oldId: input.old.id, status: 'pending', calls: 0, rounds: [], createdAt: new Date().toISOString() }
  fs.writeFileSync(path, JSON.stringify(current, null, 2) + '\n', { flag: 'wx' })
  const start = performance.now()
  try {
    const generated = await twoRound(config, input.word, input.old.frontLang, input.old.backLang, input.citations, null, round => {
      current.rounds.push(round)
      if (round.stage === 'analysis' && round.attempt === 2) retryCalls++
      fs.writeFileSync(path, JSON.stringify(current, null, 2) + '\n')
    })
    Object.assign(current, generated, { status: 'complete', zodPassed: true })
    current.candidate = { ...generated.result, id: randomUUID(), provider: config.model,
      frontLang: input.old.frontLang, backLang: input.old.backLang, citations: input.citations.map(displayCitation),
      createdAt: current.createdAt, endorse: 0, challenge: 0, notes: [] }
  } catch (error) { current.status = 'failed'; current.zodPassed = false; current.error = error.message }
  current.elapsedMs = Math.round(performance.now() - start)
  fs.writeFileSync(path, JSON.stringify(current, null, 2) + '\n')
  console.log(JSON.stringify({ word: input.word, calls: current.calls, status: current.status, magic: current.result?.magic, error: current.error }))
}
if (JSON.stringify(before) !== JSON.stringify(fingerprints())) throw Error('受保护缓存发生变化')
const summary = { finishedAt: new Date().toISOString(), deepseekCalls: total, zhihuSearchCalls: 0, zhidaCalls: 0, protectedFiles: before,
  cacheWrites: 0, deployed: false, retryCalls }
fs.writeFileSync(`${directory}/summary.json`, JSON.stringify(summary, null, 2) + '\n')
console.log(JSON.stringify(summary))
