// Three second-round-only samples; no Store, retrieval, retry or fallback calls.
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import dotenv from 'dotenv'
import { buildMagicMessages, systemPrompt, magicPrompt } from '../src/prompt.ts'
import { complete, modelConfig, roundSampling } from '../src/llm.ts'
import { filterMagic } from '../src/two-round.ts'

const directory = 'verification/magic-scenes'
if (fs.existsSync(directory)) throw Error('Existing run: refusing duplicate paid calls')
const env = dotenv.parse(fs.readFileSync('.env'))
Object.assign(process.env, env)
const config = { ...modelConfig(), sampling: roundSampling().magic }
if (config.provider !== 'openai_compatible' || config.model !== 'mimo-v2.6-pro'
  || config.base !== 'https://api.xiaomimimo.com/v1' || config.authHeader !== 'api-key'
  || config.sampling.temperature !== 1 || config.sampling.top_p !== 0.95) throw Error('Unexpected model settings')
const baselinePrompt = execFileSync('git', ['-c', 'safe.directory=' + process.cwd().replaceAll('\\', '/'),
  '-c', 'core.excludesFile=', 'show', 'HEAD:server/src/prompt.ts'], { encoding: 'utf8' })
if (baselinePrompt.split('export const magicPrompt')[0] !== fs.readFileSync('server/src/prompt.ts', 'utf8').split('export const magicPrompt')[0])
  throw Error('First-round prompt changed')
const words = ['时间', '曙光', 'serendipity']
const inputs = words.map(word => {
  const source = `verification/prompt-opus/v2/${word}.json`
  const old = JSON.parse(fs.readFileSync(source, 'utf8'))
  const analysis = old.analysis
  const layers = analysis.chosen_lost.map(index => ({ index, meaning: analysis.lost[index].meaning, gap: analysis.lost[index].gap }))
  if (!layers.length || layers.some(l => !l.gap)) throw Error('Missing cached gap: ' + word)
  const oldInput = JSON.parse(old.rounds.find(r => r.stage === 'magic').messages.find(m => m.role === 'user').content)
  if (JSON.stringify(oldInput.chosen_lost) !== JSON.stringify(layers)) throw Error('Cached second-round input mismatch')
  return { word, source, back: analysis.back, layers, old: old.magic, chosen: analysis.chosen_lost }
})
const protectedPaths = ['.env', 'server/data/demo-cache.json', 'server/data/vault-cache.json', 'server/data/vault-archive.json',
  'server/src/llm.ts', 'server/src/two-round.ts', 'server/src/generation.ts',
  'verification/demo-ask-warm.json', 'verification/demo-ask-repair.json']
const fingerprints = () => protectedPaths.map(path => ({ path, sha256: createHash('sha256').update(fs.readFileSync(path)).digest('hex') }))
const before = fingerprints()
const secrets = Object.entries(env).filter(([k,v]) => /key|secret|token|password/i.test(k) && v.length >= 8).map(([,v]) => v)
function write(name, value) {
  const text = JSON.stringify(value, null, 2) + '\n'
  if (secrets.some(s => text.includes(s))) throw Error('Credentials detected')
  fs.writeFileSync(`${directory}/${name}.json`, text)
}
fs.mkdirSync(directory, { recursive: true })
write('manifest', { words, config, systemPrompt, magicPrompt, baselinePrompt, protectedFiles: before })
const nativeFetch = globalThis.fetch
let current, calls = 0
globalThis.fetch = async (url, options) => {
  if (String(url) !== 'https://api.xiaomimimo.com/v1/chat/completions' || options.method !== 'POST'
    || options.redirect !== 'error' || calls >= words.length) throw Error('Request outside three-call evaluation scope')
  calls++
  current.calls++
  write(current.word, current)
  const response = await nativeFetch(url, options)
  current.httpStatus = response.status
  try { const body = await response.clone().json(); current.usage = body.usage; current.responseModel = body.model } catch {}
  write(current.word, current)
  return response
}
for (const input of inputs) {
  current = { ...input, messages: buildMagicMessages(input.word, input.back, input.layers), calls: 0, status: 'pending' }
  write(input.word, current)
  const start = performance.now()
  try {
    current.content = await complete(config, current.messages, null)
    const raw = JSON.parse(current.content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'))
    Object.assign(current, filterMagic(raw, input.chosen), { status: 'complete' })
  } catch (error) {
    current.status = 'failed'
    current.error = secrets.reduce((s, secret) => s.replaceAll(secret, '[REDACTED]'), String(error.message))
  }
  current.elapsedMs = Math.round(performance.now() - start)
  write(input.word, current)
  console.log(JSON.stringify({ word: input.word, status: current.status, elapsedMs: current.elapsedMs, calls: current.calls }))
}
if (JSON.stringify(before) !== JSON.stringify(fingerprints())) throw Error('Protected files changed')
write('summary', { calls, model: config.model, sampling: config.sampling, analysisCalls: 0, searchCalls: 0,
  zhidaCalls: 0, cacheWrites: 0, retries: 0, deployed: false, protectedFilesUnchanged: true })
