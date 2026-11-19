// Experiment only. Frozen prompts/inputs, no Store, retries, fallback or search.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { createHash, randomInt } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import dotenv from 'dotenv'
import { singlePrompt, evaluateSample } from './one-vs-two.mjs'
import { systemPrompt, magicPrompt } from '../src/prompt.ts'

export const directory = 'verification/one-vs-two-deepseek'
const priorDirectory = 'verification/one-vs-two'
const read = path => JSON.parse(fs.readFileSync(path, 'utf8'))
const hash = value => createHash('sha256').update(value).digest('hex')
export const prices = {
  'deepseek-flash': { off: [0.02, 1, 4], peak: [0.04, 2, 8] },
  'deepseek-v4-pro': { off: [0.15, 4.5, 13.5], peak: [0.30, 9, 27] },
}
// This experiment runs on ordinary November weekdays, outside statutory holidays.
export function tariff(at) {
  const beijing = new Date(new Date(at).getTime() + 8 * 3600_000)
  const day = beijing.getUTCDay(), hour = beijing.getUTCHours()
  return day >= 1 && day <= 5 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18)) ? 'peak' : 'off'
}
export async function requestCompletion({ model, key, sampling, messages, round, fetcher = fetch }) {
  if (!Object.hasOwn(prices, model)) throw Error('Model outside experiment scope')
  const response = await fetcher('https://api.deepseek.com/chat/completions', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, stream: false, ...sampling,
      response_format: { type: 'json_object' }, thinking: { type: 'disabled' } }),
  })
  round.httpStatus = response.status
  const body = await response.json()
  Object.assign(round, { usage: body.usage, responseModel: body.model, finishReason: body.choices?.[0]?.finish_reason })
  if (!response.ok) throw Error(`HTTP ${response.status}: ${body.error?.message || 'Request failed'}`)
  if (typeof body.choices?.[0]?.message?.content !== 'string') throw Error('Missing assistant content')
  return body.choices[0].message.content
}

async function main() {
  const prior = read(`${priorDirectory}/manifest.json`), inputs = read(`${priorDirectory}/inputs.json`)
  for (const [name, value] of Object.entries({ systemPrompt, magicPrompt, singlePrompt })) assert.equal(value, prior[name], `${name} changed`)
  const env = dotenv.parse(fs.readFileSync('.env'))
  if (!env.FALLBACK_LLM_API_KEY || env.FALLBACK_LLM_BASE_URL !== 'https://api.deepseek.com') throw Error('Missing existing DeepSeek fallback credentials')
  assert.equal(inputs.length, 8)
  for (const input of inputs) for (const label of ['甲', '乙'])
    assert.equal(hash(JSON.stringify(input)), read(`${priorDirectory}/${label}-${input.word}.json`).inputHash)
  const paths = [...prior.protectedFiles.map(x => x.path), ...fs.readdirSync(priorDirectory).map(x => `${priorDirectory}/${x}`),
    'server/scripts/one-vs-two.mjs', 'verification/one-vs-two.md']
  const fingerprint = () => paths.map(path => ({ path, sha256: hash(fs.readFileSync(path)) }))
  const before = fingerprint()
  for (const saved of prior.protectedFiles.filter(x => x.path.startsWith('server/src/'))) assert.equal(hash(fs.readFileSync(saved.path)), saved.sha256)
  if (process.argv.includes('--check')) { console.log('Frozen prompts, validators, eight citation inputs and DeepSeek key presence verified; zero calls.'); return }
  if (fs.existsSync(directory)) throw Error('Existing experiment: refusing duplicate paid calls')
  const secrets = Object.entries(env).filter(([k,v]) => /key|secret|token|password/i.test(k) && v.length >= 8).map(([,v]) => v)
  const clean = text => secrets.reduce((s,k) => s.replaceAll(k, '[REDACTED]'), text)
  const write = (name, value) => {
    const text = JSON.stringify(value, null, 2) + '\n'
    assert.equal(clean(text), text, 'Secret detected in output')
    fs.writeFileSync(`${directory}/${name}.json`, text)
  }
  const conditions = ['mimo-v2.6-pro','deepseek-flash','deepseek-v4-pro'].flatMap(model => ['A','B'].map(kind => ({ model, kind })))
  for (let i = conditions.length - 1; i > 0; i--) { const j = randomInt(i + 1); [conditions[i], conditions[j]] = [conditions[j], conditions[i]] }
  const mapping = Object.fromEntries(['甲','乙','丙','丁','戊','己'].map((label,i) => [label, conditions[i]]))
  for (const condition of Object.values(mapping)) if (condition.model === 'mimo-v2.6-pro')
    condition.priorLabel = Object.keys(prior.mapping).find(label => prior.mapping[label] === condition.kind)
  fs.mkdirSync(directory)
  write('manifest', { startedAt: new Date().toISOString(), mapping, sampling: prior.sampling, prices,
    priceSource: 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/',
    thinkingSource: 'https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/',
    checkedOn: '2026-11-19', maxNewCalls: 48, protectedFiles: before,
    promptSnapshot: `${priorDirectory}/manifest.json`, flashNonThinkingEffectiveTopP: 1 })
  let calls = 0
  const summaries = []
  const labels = Object.keys(mapping).filter(label => mapping[label].model !== 'mimo-v2.6-pro')
  for (const [i,input] of inputs.entries()) {
    const order = [...labels.slice(i % 4), ...labels.slice(0, i % 4)]
    for (const label of order) {
      const condition = mapping[label]
      const sample = { label, word: input.word, status: 'pending', rounds: [], startedAt: new Date().toISOString(), inputHash: hash(JSON.stringify(input)) }
      const save = () => write(`${label}-${input.word}`, sample)
      const start = performance.now()
      save()
      try {
        Object.assign(sample, await evaluateSample(condition.kind, input, async (stage,messages) => {
          if (calls >= 48 || sample.rounds.length >= (condition.kind === 'A' ? 1 : 2)) throw Error('Call budget exceeded')
          const sampling = stage === 'analysis' ? prior.sampling.analysis : prior.sampling.magic
          const round = { stage, sampling, messages, startedAt: new Date().toISOString(), requestNumber: ++calls }
          sample.rounds.push(round); save()
          const began = performance.now()
          try { round.content = await requestCompletion({ model: condition.model, key: env.FALLBACK_LLM_API_KEY, sampling, messages, round }); return round.content }
          catch (error) { round.error = clean(error.message); throw error }
          finally { round.elapsedMs = Math.round(performance.now() - began); save() }
        }, data => { Object.assign(sample, data); save() }), { status: 'complete' })
      } catch (error) { sample.status = 'failed'; sample.error = clean(error.message) }
      sample.elapsedMs = Math.round(performance.now() - start); save()
      summaries.push({ label, model: condition.model, kind: condition.kind, word: input.word, status: sample.status, calls: sample.rounds.length, elapsedMs: sample.elapsedMs })
      console.log(JSON.stringify(summaries.at(-1)))
    }
  }
  assert.deepEqual(fingerprint(), before)
  write('summary', { finishedAt: new Date().toISOString(), calls, samples: summaries, newMimoCalls: 0,
    searchCalls: 0, zhidaCalls: 0, retries: 0, fallbackCalls: 0, cacheWrites: 0, deployed: false, protectedFilesUnchanged: true })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(error => { console.error(error.message); process.exitCode = 1 })
