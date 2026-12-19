// Experiment only: never imported by the application; no Store or retriever calls.
import fs from 'node:fs'
import { createHash, randomInt } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import dotenv from 'dotenv'
import { systemPrompt, magicPrompt, buildMessages, buildMagicMessages } from '../src/experiments/legacy/prompt.ts'
import { validateAnalysis, filterMagic } from '../src/experiments/legacy/two-round.ts'
import { complete, modelConfig, roundSampling, validateContent } from '../src/experiments/legacy/llm.ts'

// Mechanical merge: remove only round boundaries and replace the two JSON envelopes.
const analysisEnvelope = systemPrompt.split('\n').at(-1)
const magicEnvelope = magicPrompt.split('\n').at(-1)
const bridge = '你只负责设计一个具体的小魔法。输入包含选定的最多两层丢失的意义（各带原始索引和 gap），以及原词、译词两个标签；标签不是新的取材来源。'
const analysisShape = JSON.parse(analysisEnvelope.slice('只返回 JSON：'.length, -1))
const magicShape = JSON.parse(magicEnvelope.slice(magicEnvelope.indexOf('：') + 1, -1))
export const singlePrompt = [
  systemPrompt.replace('本轮只做词义分析，不设计魔法。', '').replace(analysisEnvelope, '').trimEnd(),
  magicPrompt.replace(bridge, '原词、译词两个标签不是新的取材来源。').replace(magicEnvelope, '').trimEnd(),
  '只返回一个 JSON（每层 2 个候选，一层时 2 项，两层时 4 项）：' + JSON.stringify({ ...analysisShape, ...magicShape }) + '。',
].join('\n\n')

const parse = text => JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'))
const analysisFields = ['front','back','lost','chosen_lost','answer','confidence']
const projectAnalysis = raw => Object.fromEntries(analysisFields.filter(k => Object.hasOwn(raw,k)).map(k => [k,raw[k]]))

// Both arms use the same production validators. No format retry or fallback here.
export async function evaluateSample(kind, input, request, capture = () => {}) {
  const messages = buildMessages(input.word, input.source, input.target, input.citations)
  let raw, analysis
  if (kind === 'A') {
    raw = parse(await request('single', [{ role: 'system', content: singlePrompt }, messages[1]]))
    analysis = validateAnalysis(JSON.stringify(projectAnalysis(raw)), input.word, input.citations)
  } else {
    analysis = validateAnalysis(await request('analysis', messages), input.word, input.citations)
  }
  capture({ analysis })
  if (!analysis.chosen_lost.length) throw Error('没有尚有意义丢失的合格来源层，停止魔法生成')
  if (kind === 'B') raw = parse(await request('magic', buildMagicMessages(input.word, analysis.back,
    analysis.chosen_lost.map(index => ({ index, meaning: analysis.lost[index].meaning, gap: analysis.lost[index].gap })))))
  const { magic, filtering } = filterMagic(raw, analysis.chosen_lost)
  capture({ magic, filtering })
  const validated = validateContent(JSON.stringify({ ...analysis, magic: magic.magic, selected_lost: magic.selected_lost }), input.word, input.citations)
  if (!validated.valid) throw Error(validated.issues.join('；'))
  if (validated.unknownIds.length) throw Error('出现未知引用 ID')
  return { analysis, magic, filtering, result: validated.result }
}

const read = path => JSON.parse(fs.readFileSync(path, 'utf8'))
export function loadInputs() {
  const opus = read('verification/prompt-opus/inputs.json').inputs
  const historical = read('verification/vault-regen/inputs.json').inputs
  return ['时间','serendipity','加油','江湖','cozy','承认','嫁娶','雾霭'].map(word => {
    let input, sourceFile
    if (opus.some(i => i.word === word)) {
      input = opus.find(i => i.word === word)
      sourceFile = 'verification/prompt-opus/inputs.json'
    } else {
      const row = historical.find(i => i.word === word)
      input = { word, source: row.old.frontLang, target: row.old.backLang, citations: row.citations }
      sourceFile = `verification/model-compare/甲-${word}.json`
      const prior = read(sourceFile).rounds.find(r => r.stage === 'analysis').messages.find(m => m.role === 'user').content
      if (JSON.stringify(JSON.parse(prior)) !== JSON.stringify(JSON.parse(buildMessages(word, input.source, input.target, input.citations)[1].content)))
        throw Error('Historical citations differ from model-compare: ' + word)
    }
    if (input.error || !input.citations.length || input.citations.some(c => !c.context)) throw Error('Missing cached context: ' + word)
    return { word, source: input.source, target: input.target, citations: input.citations, sourceFile }
  })
}

async function main() {
  const directory = 'verification/one-vs-two'
  if (fs.existsSync(directory)) throw Error('Existing experiment: refusing duplicate calls')
  const env = dotenv.parse(fs.readFileSync('.env'))
  Object.assign(process.env, env)
  if (!env.LLM_API_KEY) throw Error('Missing .env model key')
  const primary = modelConfig(), sampling = roundSampling()
  if (primary.provider !== 'openai_compatible' || primary.model !== 'mimo-v2.6-pro'
    || primary.base !== 'https://api.xiaomimimo.com/v1' || primary.authHeader !== 'api-key'
    || sampling.analysis.temperature !== 0.5 || sampling.magic.temperature !== 1 || sampling.magic.top_p !== 0.95)
    throw Error('Unexpected model or sampling settings')
  const inputs = loadInputs()
  if (process.argv.includes('--check-inputs')) { console.log('Eight cached inputs verified; zero requests.'); return }
  const protectedPaths = ['.env','server/data/demo-cache.json','server/data/vault-cache.json','server/data/vault-archive.json',
    'verification/demo-ask-warm.json','verification/demo-ask-repair.json','server/src/prompt.ts','server/src/llm.ts',
    'server/src/two-round.ts','server/src/generation.ts','server/src/routes.ts','server/src/ask-service.ts']
  const fingerprint = () => protectedPaths.map(path => ({ path, sha256: createHash('sha256').update(fs.readFileSync(path)).digest('hex') }))
  const before = fingerprint(), secrets = Object.entries(env).filter(([k,v]) => /key|secret|token|password/i.test(k) && v.length>=8).map(([,v]) => v)
  function write(name, data) {
    const text = JSON.stringify(data,null,2)+'\n'
    if (secrets.some(s => text.includes(s))) throw Error('Credentials detected in output')
    fs.writeFileSync(`${directory}/${name}.json`,text)
  }
  fs.mkdirSync(directory)
  const mapping = randomInt(2) ? { 甲:'A',乙:'B' } : { 甲:'B',乙:'A' }
  const prices = { currency:'CNY',perTokens:1000000,cacheHit:0.025,cacheMiss:3,output:6,
    source:'https://mimo.mi.com/docs/en-US/pricing',checkedOn:'2026-11-19',isBill:false }
  write('manifest',{startedAt:new Date().toISOString(),mapping,primary,sampling,prices,protectedFiles:before,
    systemPrompt,magicPrompt,singlePrompt,mergeEdits:{removeAnalysisBoundary:'本轮只做词义分析，不设计魔法。',replaceMagicBridge:bridge,
      removeEnvelopes:[analysisEnvelope,magicEnvelope]},maxCalls:24})
  write('inputs',inputs)
  const nativeFetch = globalThis.fetch
  let current, activeRound, calls=0
  globalThis.fetch = async (url, options={}) => {
    if (String(url) !== 'https://api.xiaomimimo.com/v1/chat/completions' || options.method !== 'POST' || options.redirect !== 'error' || calls >=24)
      throw Error('Request outside experiment scope')
    calls++
    activeRound.requestNumber=calls
    write(current.label+'-'+current.word,current)
    const response=await nativeFetch(url,options)
    activeRound.httpStatus=response.status
    try { const body=await response.clone().json();activeRound.usage=body.usage;activeRound.responseModel=body.model;activeRound.finishReason=body.choices?.[0]?.finish_reason } catch {}
    write(current.label+'-'+current.word,current)
    return response
  }
  const summaries=[]
  for (const [index,input] of inputs.entries()) {
    const order=index%2 ? ['乙','甲'] : ['甲','乙']
    for (const label of order) {
      current={label,word:input.word,status:'pending',rounds:[],startedAt:new Date().toISOString(),inputHash:createHash('sha256').update(JSON.stringify(input)).digest('hex')}
      const start=performance.now()
      write(label+'-'+input.word,current)
      try {
        const output=await evaluateSample(mapping[label],input,async(stage,messages)=>{
          const config={...primary,sampling:stage==='analysis'?sampling.analysis:sampling.magic}
          activeRound={stage,sampling:config.sampling,messages,startedAt:new Date().toISOString()}
          current.rounds.push(activeRound)
          const began=performance.now()
          try { activeRound.content=await complete(config,messages,null);return activeRound.content }
          catch(error) { activeRound.error=String(error.message);throw error }
          finally { activeRound.elapsedMs=Math.round(performance.now()-began);write(label+'-'+input.word,current) }
        },data=>{Object.assign(current,data);write(label+'-'+input.word,current)})
        Object.assign(current,output,{status:'complete'})
      } catch(error) {
        current.status='failed'
        current.error=secrets.reduce((s,k)=>s.replaceAll(k,'[REDACTED]'),String(error.message))
      }
      current.elapsedMs=Math.round(performance.now()-start)
      write(label+'-'+input.word,current)
      summaries.push({label,word:input.word,status:current.status,calls:current.rounds.length,elapsedMs:current.elapsedMs})
      console.log(JSON.stringify(summaries.at(-1)))
    }
  }
  if (JSON.stringify(before)!==JSON.stringify(fingerprint())) throw Error('Protected files changed')
  write('summary',{finishedAt:new Date().toISOString(),calls,samples:summaries,searchCalls:0,zhidaCalls:0,fallbackCalls:0,
    retries:0,cacheWrites:0,deployed:false,protectedFilesUnchanged:true})
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(error=>{console.error(error.message);process.exitCode=1})
