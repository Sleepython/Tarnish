// 仅授权的模型对比；不调用 Store、检索器或线上应用。
import fs from 'node:fs'
import { createHash, randomInt } from 'node:crypto'
import dotenv from 'dotenv'
import { twoRound } from '../src/two-round.ts'
import { models, createTransport } from './model-compare-transport.mjs'

const directory = 'verification/model-compare'
const words = ['曙光','撒娇','承认','时间','雾霭','嫁娶','追溯']
const read = path => JSON.parse(fs.readFileSync(path, 'utf8'))
const env = dotenv.parse(fs.readFileSync('.env')) // 不覆盖 process.env 或现有 LLM_* 配置。
if (!env.LLM_API_KEY || !env.MIMO_API_KEY?.startsWith('sk-')) throw Error('请在 .env 配置两个按量付费 Key')
const secrets = [env.LLM_API_KEY, env.MIMO_API_KEY]
function write(path, value, options) {
  const text = JSON.stringify(value, null, 2) + '\n'
  if (secrets.some(secret => text.includes(secret))) throw Error('输出中发现凭据，已阻止写入')
  fs.writeFileSync(path, text, options)
}
if (fs.existsSync(directory)) throw Error('对比目录已存在，禁止自动重复调用')
const inputs = read('verification/vault-regen/inputs.json').inputs
for (const word of words) if (!inputs.find(row=>row.word===word)?.citations.every(c=>c.context)) throw Error('缺少历史摘录')
const protectedPaths = ['.env','server/src/prompt.ts','server/data/demo-cache.json','server/data/vault-cache.json',
  'server/data/vault-archive.json','verification/demo-ask-warm.json','verification/demo-ask-repair.json']
const fingerprints = () => protectedPaths.map(path=>({path,sha256:createHash('sha256').update(fs.readFileSync(path)).digest('hex')}))
const before = fingerprints()
const shuffled = [...models]
for (let i=shuffled.length-1;i>0;i--) { const j=randomInt(i+1); [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]] }
const mapping = Object.fromEntries(['甲','乙','丙','丁'].map((label,i)=>[label,shuffled[i].model]))
fs.mkdirSync(directory)
write(`${directory}/manifest.json`, { startedAt:new Date().toISOString(),words,mapping,protectedFiles:before,models }, {flag:'wx'})

const nativeFetch = globalThis.fetch
let current, generationCalls=0, billingCalls=0
globalThis.fetch = async (url, options={}) => {
  const u=new URL(url)
  const isChat = (u.origin==='https://api.deepseek.com'&&u.pathname==='/chat/completions')
    ||(u.origin==='https://api.xiaomimimo.com'&&u.pathname==='/v1/chat/completions')
  const isBilling = (u.origin==='https://api.deepseek.com'&&u.pathname==='/user/balance')
    ||(u.origin==='https://api.xiaomimimo.com'&&['/v1/platform/balance','/v1/platform/usage/daily','/v1/platform/billing/daily'].includes(u.pathname))
  if(u.username||u.password||u.hash||options.redirect!=='error'
    || !(isChat&&options.method==='POST'||isBilling&&options.method==='GET')) throw Error('已阻止未授权网络请求')
  if(isChat){generationCalls++;current.calls++}else billingCalls++
  return nativeFetch(url, options)
}
async function billing(config) {
  const mimo=config.auth==='api-key', key=env[config.keyName]
  const headers=mimo?{'api-key':key}:{Authorization:'Bearer '+key}
  const date=new Date().toISOString().slice(0,10)
  const urls=mimo?[['balance',config.base+'/platform/balance'],
    ['usage',config.base+`/platform/usage/daily?start_date=${date}&end_date=${date}`],
    ['bill',config.base+`/platform/billing/daily?start_date=${date}&end_date=${date}`]]:[['balance',config.base+'/user/balance']]
  const result={readAt:new Date().toISOString()}
  for(const [kind,url] of urls)try {
    const r=await fetch(url,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(15_000)})
    if(!r.ok){result[kind]={httpStatus:r.status};continue}
    const data=await r.json()
    // 用量仅保留这次模型的记录，并去掉即使脱敏的 Key。
    result[kind]=kind==='usage'?{data:(data.data??[]).filter(row=>row.name===config.model).map(({masked_api_key,...row})=>row)}:data
  }catch {result[kind]={error:'财务查询失败'}}
  return result
}

for(const config of models) {
  const label=Object.keys(mapping).find(k=>mapping[k]===config.model)
  if(config.reuse){
    for(const word of words){
      const source=`verification/vault-regen-${word==='追溯'?'v2':'v3'}/${word}.json`
      const previous=read(source)
      write(`${directory}/${label}-${word}.json`,{...previous,label,reusedFrom:source,newCalls:0,usageAvailable:false},{flag:'wx'})
    }
    continue
  }
  const ledger={before:await billing(config)}
  write(`${directory}/${label}-billing.json`,ledger,{flag:'wx'})
  for(const word of words) {
    const input=inputs.find(row=>row.word===word), path=`${directory}/${label}-${word}.json`
    current={label,word,status:'pending',calls:0,rounds:[],responses:[],startedAt:new Date().toISOString()}
    write(path,current,{flag:'wx'})
    const start=performance.now()
    const request=createTransport(config,env[config.keyName],response=>{current.responses.push(response);write(path,current)})
    try {
      const generated=await twoRound({provider:'openai_compatible',model:config.model,base:config.base},word,
        input.old.frontLang,input.old.backLang,input.citations,null,round=>{current.rounds.push(round);write(path,current)},request)
      Object.assign(current,generated,{status:'complete',zodPassed:true})
    }catch(error){current.status='failed';current.zodPassed=false;current.error=error.message}
    current.elapsedMs=Math.round(performance.now()-start)
    current.formatRetries=current.rounds.filter(r=>r.stage==='analysis'&&r.attempt===2).length
    write(path,current)
    console.log(JSON.stringify({label,word,status:current.status,calls:current.calls,elapsedMs:current.elapsedMs}))
  }
  ledger.after=await billing(config)
  write(`${directory}/${label}-billing.json`,ledger)
}
if(JSON.stringify(before)!==JSON.stringify(fingerprints()))throw Error('保护文件发生变化')
write(`${directory}/summary.json`,{finishedAt:new Date().toISOString(),generationCalls,billingCalls,zhihuSearchCalls:0,zhidaCalls:0,
  protectedFilesUnchanged:true,cacheWrites:0,deployed:false})
console.log(JSON.stringify({generationCalls,billingCalls,complete:true}))
