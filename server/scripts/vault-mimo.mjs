// Explicitly authorized candidates only: no Store, retrieval, or Zhida imports/calls.
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import dotenv from 'dotenv'
import { twoRound } from '../src/two-round.ts'
import { complete, modelConfig, fallbackLlmConfig, roundSampling } from '../src/llm.ts'

const directory='verification/vault-mimo'
const words=['ditto','serendipity','气','行至水穷处','回溯','时间','曙光','雾霭']
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const env=dotenv.parse(fs.readFileSync('.env'));Object.assign(process.env,env)
const primary=modelConfig(),fallback=fallbackLlmConfig(),sampling=roundSampling()
if(primary.model!=='mimo-v2.6-pro'||primary.base!=='https://api.xiaomimimo.com/v1'||primary.authHeader!=='api-key'
  ||fallback?.model!=='deepseek-flash'||fallback.base!=='https://api.deepseek.com')throw Error('配置与授权不符')
const secrets=Object.entries(env).filter(([k,v])=>/key|secret|token|password/i.test(k)&&v.length>=8).map(([,v])=>v)
const write=(p,value,options)=>{const text=JSON.stringify(value,null,2)+'\n';if(secrets.some(s=>text.includes(s)))throw Error('输出含凭据');fs.writeFileSync(p,text,options)}
const paths=['.env','server/src/prompt.ts','server/data/demo-cache.json','server/data/vault-cache.json','server/data/vault-archive.json','verification/demo-ask-warm.json','verification/demo-ask-repair.json']
const fingerprints=()=>paths.map(path=>({path,sha256:createHash('sha256').update(fs.readFileSync(path)).digest('hex')}))
const before=fingerprints(),inputs=read('verification/vault-regen/inputs.json').inputs
for(const word of words)if(!inputs.find(x=>x.word===word)?.citations.every(c=>c.context))throw Error('缺少历史摘录')
if(fs.existsSync(directory))throw Error('候选目录已存在，禁止重复生成')
fs.mkdirSync(directory)
write(directory+'/manifest.json',{startedAt:new Date().toISOString(),words,primary,fallback,sampling,protectedFiles:before},{flag:'wx'})
const nativeFetch=globalThis.fetch
let current,path,billingCalls=0
const callCounts={}
globalThis.fetch=async(url,options={})=>{
  const u=new URL(url),chat=(u.origin==='https://api.xiaomimimo.com'&&u.pathname==='/v1/chat/completions')||(u.origin==='https://api.deepseek.com'&&u.pathname==='/chat/completions')
  const billing=(u.origin==='https://api.xiaomimimo.com'&&u.pathname==='/v1/platform/usage/daily')||(u.origin==='https://api.deepseek.com'&&u.pathname==='/user/balance')
  if(u.username||u.password||u.hash||options.redirect!=='error'||!(chat&&options.method==='POST'||billing&&options.method==='GET'))throw Error('未授权网络请求')
  let record
  if(chat){const body=JSON.parse(options.body);callCounts[body.model]=(callCounts[body.model]||0)+1
    record={model:body.model,temperature:body.temperature,top_p:body.top_p,startedAt:new Date().toISOString()};current.responses.push(record);write(path,current)
  }else billingCalls++
  try{
    const r=await nativeFetch(url,options)
    if(record){record.httpStatus=r.status;try{const data=await r.clone().json();record.usage=data.usage;record.finishReason=data.choices?.[0]?.finish_reason}catch{};write(path,current)}
    return r
  }catch(error){if(record){record.error=error.name;write(path,current)}throw error}
}
async function billing(){
  const date=new Date().toISOString().slice(0,10),out={readAt:new Date().toISOString()}
  for(const [name,url,headers] of [['mimo',primary.base+`/platform/usage/daily?start_date=${date}&end_date=${date}`,{'api-key':env.LLM_API_KEY}],
    ['deepseek',fallback.base+'/user/balance',{Authorization:'Bearer '+env.FALLBACK_LLM_API_KEY}]]){
    try{const r=await fetch(url,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok){out[name]={httpStatus:r.status};continue}
      const data=await r.json();out[name]=name==='mimo'?{data:(data.data||[]).filter(r=>r.name===primary.model).map(({masked_api_key,...row})=>row)}:data
    }catch{out[name]={error:'财务查询失败'}}
  }return out
}
const ledger={before:await billing()};write(directory+'/billing.json',ledger,{flag:'wx'})
for(const word of words){
  const input=inputs.find(x=>x.word===word);path=directory+'/'+word+'.json'
  current={word,status:'pending',rounds:[],responses:[],startedAt:new Date().toISOString()};write(path,current,{flag:'wx'})
  const start=performance.now()
  try{const result=await twoRound(primary,word,input.old.frontLang,input.old.backLang,input.citations,null,
    round=>{current.rounds.push(round);write(path,current)},complete,{fallbacks:[fallback]})
    Object.assign(current,result,{status:'complete',zodPassed:true})
  }catch(error){Object.assign(current,{status:'failed',zodPassed:false,error:error.message})}
  current.elapsedMs=Math.round(performance.now()-start);current.formatRetries=current.rounds.filter(r=>r.attempt===2).length;write(path,current)
  console.log(JSON.stringify({word,status:current.status,models:current.models,calls:current.responses.length,elapsedMs:current.elapsedMs}))
}
ledger.after=await billing();write(directory+'/billing.json',ledger)
if(JSON.stringify(before)!==JSON.stringify(fingerprints()))throw Error('保护文件变化')
write(directory+'/summary.json',{finishedAt:new Date().toISOString(),callCounts,billingCalls,zhihuSearchCalls:0,zhidaCalls:0,cacheWrites:0,deployed:false,protectedFilesUnchanged:true})
console.log(JSON.stringify({callCounts,complete:true}))
