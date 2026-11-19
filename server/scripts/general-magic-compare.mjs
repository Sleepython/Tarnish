// Candidate-only experiment: no Store, retriever, fallback, retry or production mutation.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { createHash, randomInt } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import dotenv from 'dotenv'
import { singlePrompt, evaluateSample } from './one-vs-two.mjs'
import { systemPrompt, magicPrompt } from '../src/prompt.ts'
import { prices as deepseekPrices, tariff } from './one-vs-two-deepseek.mjs'

export const directory = 'verification/general-magic-compare'
export const configs = [
  { model:'mimo-v2.6-flash', base:'https://api.xiaomimimo.com/v1', keyEnv:'MIMO_API_KEY', auth:'api-key' },
  { model:'mimo-v2.6-pro', base:'https://api.xiaomimimo.com/v1', keyEnv:'MIMO_API_KEY', auth:'api-key' },
  { model:'deepseek-flash', base:'https://api.deepseek.com', keyEnv:'FALLBACK_LLM_API_KEY', auth:'Bearer' },
  { model:'deepseek-v4-pro', base:'https://api.deepseek.com', keyEnv:'FALLBACK_LLM_API_KEY', auth:'Bearer' },
]
export const prices = { ...deepseekPrices,
  'mimo-v2.6-flash': { fixed:[0.02,1,2] }, 'mimo-v2.6-pro': { fixed:[0.025,3,6] } }
export function usageFee(model, round) {
  const u=round.usage
  if (!u || ![u.prompt_tokens,u.completion_tokens,u.total_tokens].every(Number.isFinite)) return null
  const hit=u.prompt_cache_hit_tokens??u.prompt_tokens_details?.cached_tokens??0
  assert.ok(hit>=0 && hit<=u.prompt_tokens)
  const rate=prices[model].fixed??prices[model][tariff(round.startedAt)]
  return { tokens:u.total_tokens,hit,miss:u.prompt_tokens-hit,output:u.completion_tokens,
    fee:(hit*rate[0]+(u.prompt_tokens-hit)*rate[1]+u.completion_tokens*rate[2])/1e6,
    tariff:prices[model].fixed?'fixed':tariff(round.startedAt) }
}
export async function requestCompletion({ model,key,sampling,messages,round,fetcher=fetch }) {
  const config=configs.find(c=>c.model===model)
  if (!config || !key) throw Error('Missing key or model outside experiment scope')
  const response=await fetcher(config.base+'/chat/completions',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(30_000),
    headers:{'Content-Type':'application/json',...(config.auth==='api-key'?{'api-key':key}:{Authorization:`Bearer ${key}`})},
    body:JSON.stringify({model,messages,stream:false,...sampling,response_format:{type:'json_object'},thinking:{type:'disabled'}}),
  })
  round.httpStatus=response.status
  const body=await response.json()
  Object.assign(round,{usage:body.usage,responseModel:body.model,finishReason:body.choices?.[0]?.finish_reason})
  if (!response.ok) throw Error(`HTTP ${response.status}: ${body.error?.message||'Request failed'}`)
  if (typeof body.choices?.[0]?.message?.content!=='string') throw Error('Missing assistant content')
  return body.choices[0].message.content
}
export async function evaluate(kind,input,request,capture=()=>{}) {
  const output=await evaluateSample(kind,input,request,capture)
  // Same selected-candidate mapping as current production twoRound; no extra generation.
  output.result.usageScenario=output.magic.candidates[output.magic.selected].who_needs_it
  return output
}
const read=path=>JSON.parse(fs.readFileSync(path,'utf8'))
const hash=value=>createHash('sha256').update(value).digest('hex')
async function main() {
  const oldDirectory='verification/one-vs-two', inputs=read(`${oldDirectory}/inputs.json`)
  const env=dotenv.parse(fs.readFileSync('.env'))
  for(const c of configs) assert.ok(env[c.keyEnv],`Missing local ${c.keyEnv}`)
  assert.equal(env.FALLBACK_LLM_BASE_URL,'https://api.deepseek.com')
  assert.deepEqual(inputs.map(i=>i.word),['时间','serendipity','加油','江湖','cozy','承认','嫁娶','雾霭'])
  for(const input of inputs) for(const label of ['甲','乙'])
    assert.equal(hash(JSON.stringify(input)),read(`${oldDirectory}/${label}-${input.word}.json`).inputHash)
  const sampling={analysis:{temperature:0.5},magic:{temperature:1,top_p:0.95}}
  const protectedPaths=[...read('verification/one-vs-two-deepseek/manifest.json').protectedFiles.map(f=>f.path),
    ...fs.readdirSync('verification/one-vs-two-deepseek').map(f=>`verification/one-vs-two-deepseek/${f}`),
    'verification/one-vs-two-models.md','client/src/components/ResultCard.tsx','client/src/style.css']
  const fingerprint=()=>[...new Set(protectedPaths)].map(path=>({path,sha256:hash(fs.readFileSync(path))}))
  const before=fingerprint()
  if(process.argv.includes('--check')) {console.log('Eight frozen inputs; four model keys present; no API calls.');return}
  if(fs.existsSync(directory))throw Error('Existing experiment: refusing duplicate calls')
  const secrets=Object.entries(env).filter(([k,v])=>/key|secret|token|password/i.test(k)&&v.length>=8).map(([,v])=>v)
  const clean=s=>secrets.reduce((text,key)=>text.replaceAll(key,'[REDACTED]'),s)
  const write=(name,value)=>{
    const text=JSON.stringify(value,null,2)+'\n';assert.equal(clean(text),text,'Secret detected in output')
    fs.writeFileSync(`${directory}/${name}.json`,text)
  }
  const conditions=configs.flatMap(c=>['A','B'].map(kind=>({model:c.model,kind})))
  for(let i=conditions.length-1;i>0;i--){const j=randomInt(i+1);[conditions[i],conditions[j]]=[conditions[j],conditions[i]]}
  const mapping=Object.fromEntries(['甲','乙','丙','丁','戊','己','庚','辛'].map((label,i)=>[label,conditions[i]]))
  fs.mkdirSync(directory)
  write('manifest',{startedAt:new Date().toISOString(),mapping,sampling,prices,configs,systemPrompt,magicPrompt,singlePrompt,
    checkedOn:'2026-11-19',maxCalls:96,concurrency:'Four model workers; each model strictly serial, A/B order alternates by word.',
    protectedFiles:before,flashNonThinkingEffectiveTopP:1,
    priceSources:{deepseek:'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/',
      mimo:'https://mimo.mi.com/docs/zh-CN/quick-start/usage-guide/text-generation/batch-api'},
    thinkingSources:{deepseek:'https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/',
      mimo:'https://mimo.mi.com/docs/zh-CN/quick-start/usage-guide/text-generation/deep-thinking'}})
  write('inputs',inputs)
  let calls=0
  const summaries=[]
  const workers=await Promise.allSettled(configs.map(async(config,modelIndex)=>{
    let modelCalls=0
    for(const [i,input]of inputs.entries())for(const kind of (i+modelIndex)%2?['B','A']:['A','B']) {
      const label=Object.keys(mapping).find(l=>mapping[l].model===config.model&&mapping[l].kind===kind)
      const sample={label,word:input.word,status:'pending',rounds:[],startedAt:new Date().toISOString(),inputHash:hash(JSON.stringify(input))}
      const save=()=>write(label+'-'+input.word,sample),start=performance.now();save()
      try {
        Object.assign(sample,await evaluate(kind,input,async(stage,messages)=>{
          if(calls>=96||modelCalls>=24||sample.rounds.length>=(kind==='A'?1:2))throw Error('Call budget exceeded')
          const round={stage,sampling:stage==='analysis'?sampling.analysis:sampling.magic,messages,startedAt:new Date().toISOString(),requestNumber:++calls}
          modelCalls++;sample.rounds.push(round);save();const began=performance.now()
          try {round.content=await requestCompletion({model:config.model,key:env[config.keyEnv],sampling:round.sampling,messages,round});return round.content}
          catch(error){round.error=clean(error.message);round.errorName=error.name;throw error}
          finally{round.elapsedMs=Math.round(performance.now()-began);save()}
        },data=>{Object.assign(sample,data);save()}),{status:'complete'})
      }catch(error){sample.status='failed';sample.error=clean(error.message)}
      sample.elapsedMs=Math.round(performance.now()-start);save()
      summaries.push({label,model:config.model,kind,word:input.word,status:sample.status,calls:sample.rounds.length,elapsedMs:sample.elapsedMs})
      console.log(JSON.stringify(summaries.at(-1)))
    }
  }))
  for(const worker of workers)if(worker.status==='rejected')throw worker.reason
  assert.deepEqual(fingerprint(),before)
  write('summary',{finishedAt:new Date().toISOString(),calls,samples:summaries,searchCalls:0,zhidaCalls:0,retries:0,fallbackCalls:0,cacheWrites:0,
    deployed:false,protectedFilesUnchanged:true})
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(error=>{console.error(error.message);process.exitCode=1})
