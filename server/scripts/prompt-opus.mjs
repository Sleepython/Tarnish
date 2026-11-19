// Explicit evaluation only. Inputs and outputs live in verification, never application caches.
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import dotenv from 'dotenv'
import { twoRound } from '../src/two-round.ts'
import { complete, modelConfig, fallbackLlmConfig, roundSampling } from '../src/llm.ts'
import { systemPrompt, magicPrompt } from '../src/prompt.ts'
import { ZhihuClient, ZhihuError } from '../src/zhihu/client.ts'
import { CombinedRetriever } from '../src/retrievers/index.ts'

const mode=process.argv[2]||'v1',root='verification/prompt-opus',read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
if(!['v1','v2','billing'].includes(mode))throw Error('Use v1, v2, or billing')
const env=dotenv.parse(fs.readFileSync('.env'));Object.assign(process.env,env)
const primary=modelConfig(),fallback=fallbackLlmConfig(),sampling=roundSampling()
if(primary.model!=='mimo-v2.6-pro'||primary.base!=='https://api.xiaomimimo.com/v1'||primary.authHeader!=='api-key'
  ||fallback?.model!=='deepseek-flash'||fallback.base!=='https://api.deepseek.com')throw Error('Unexpected model configuration')
const words=['气','囫囵吞枣','时间','曙光','serendipity','加油','江湖','cozy'],fresh=new Set(['加油','江湖','cozy'])
const secrets=Object.entries(env).filter(([k,v])=>/key|secret|token|password/i.test(k)&&v.length>=8).map(([,v])=>v)
function write(p,data,options){const text=JSON.stringify(data,null,2)+'\n';if(secrets.some(s=>text.includes(s)))throw Error('Credentials detected');fs.writeFileSync(p,text,options)}
const protectedPaths=['.env','server/data/demo-cache.json','server/data/vault-cache.json','server/data/vault-archive.json','verification/demo-ask-warm.json','verification/demo-ask-repair.json']
const fingerprints=()=>protectedPaths.map(path=>({path,sha256:createHash('sha256').update(fs.readFileSync(path)).digest('hex')}))
const before=fingerprints(),nativeFetch=globalThis.fetch,counts={},queries=[]
let current,path,searchWord,limited=false,billingCalls=0
globalThis.fetch=async(url,options={})=>{
  const u=new URL(url)
  const chat=(u.origin==='https://api.xiaomimimo.com'&&u.pathname==='/v1/chat/completions')||(u.origin==='https://api.deepseek.com'&&u.pathname==='/chat/completions')
  const billing=u.origin==='https://api.xiaomimimo.com'&&u.pathname==='/v1/platform/usage/daily'
  const search=u.origin==='https://developer.zhihu.com'&&u.pathname==='/api/v1/content/zhihu_search'
  if(u.username||u.password||u.hash||options.redirect!=='error'||!(chat&&options.method==='POST'||(billing||search)&&options.method==='GET'))throw Error('Unauthorized request blocked')
  if(search&&(mode!=='v1'||limited||!fresh.has(searchWord)))throw Error('Search outside authorized scope')
  let record
  if(chat){const b=JSON.parse(options.body);counts[b.model]=(counts[b.model]||0)+1
    record={model:b.model,temperature:b.temperature,top_p:b.top_p,startedAt:new Date().toISOString()};current.responses.push(record);write(path,current)
  }else if(search){queries.push({word:searchWord,query:u.searchParams.get('Query'),count:u.searchParams.get('Count')});write(root+'/search-requests.json',queries)}else billingCalls++
  try{const response=await nativeFetch(url,options)
    if(record){record.httpStatus=response.status;try{const json=await response.clone().json();record.usage=json.usage;record.finishReason=json.choices?.[0]?.finish_reason}catch{};write(path,current)}
    if(search){const raw=await response.clone().json();if(Number(raw?.Code)===30001||response.status===429)limited=true
      write(`${root}/search-${searchWord}-${queries.length}.json`,raw,{flag:'wx'})}
    return response
  }catch(error){if(record){record.error=error.name;write(path,current)}throw error}
}
async function billing(date=new Date().toISOString().slice(0,10)){
  const response=await fetch(primary.base+`/platform/usage/daily?start_date=${date}&end_date=${date}`,{method:'GET',redirect:'error',headers:{'api-key':env.LLM_API_KEY},signal:AbortSignal.timeout(15000)})
  if(!response.ok)throw Error('Billing HTTP '+response.status)
  const data=await response.json();return{readAt:new Date().toISOString(),date,data:(data.data||[]).filter(r=>r.name===primary.model).map(({masked_api_key,...r})=>r)}
}
if(mode==='billing'){
  const version=process.argv[3]||'v1',p=`${root}/${version}/billing.json`,ledger=read(p)
  ledger.settled=await billing(ledger.before.date);ledger.settlementQueries=(ledger.settlementQueries||0)+1;write(p,ledger)
  console.log(JSON.stringify(ledger.settled));process.exit(0)
}
const directory=root+'/'+mode
if(fs.existsSync(directory))throw Error('Existing run: refusing duplicate generation')
fs.mkdirSync(directory,{recursive:true})
write(directory+'/manifest.json',{startedAt:new Date().toISOString(),words,primary,fallback,sampling,systemPrompt,magicPrompt,protectedFiles:before},{flag:'wx'})
const ledger={before:await billing()};write(directory+'/billing.json',ledger,{flag:'wx'})
let inputs
if(mode==='v1'){
  const old=read('verification/vault-regen/inputs.json').inputs
  inputs=words.filter(w=>!fresh.has(w)).map(word=>{const i=old.find(x=>x.word===word);if(!i?.citations.every(c=>c.context))throw Error('Missing cached context');return{word,source:i.old.frontLang,target:i.old.backLang,citations:i.citations,origin:'cached'}})
  const memory=new Map(),cache={get:async k=>memory.get(k),put:async(k,v)=>{memory.set(k,v)}}
  const client=new ZhihuClient(env.ZHIHU_ACCESS_SECRET,cache,globalThis.fetch),retriever=new CombinedRetriever(client)
  for(const word of fresh){searchWord=word;const source=word==='cozy'?'en':'zh',target=source==='en'?'zh':'en'
    try{if(limited)throw new ZhihuError('Search halted after rate limit',true)
      inputs.push({word,source,target,citations:await retriever.search(word,source,target,true),origin:'zhihu-search'})
    }catch(error){inputs.push({word,source,target,citations:[],origin:'search-failed',error:error.message});if(error instanceof ZhihuError&&error.limited)limited=true}
    write(root+'/inputs.json',{inputs})
  }
}else inputs=read(root+'/inputs.json').inputs
for(const word of words){
  const input=inputs.find(x=>x.word===word);path=directory+'/'+word+'.json'
  current={word,status:'pending',rounds:[],responses:[],startedAt:new Date().toISOString()};write(path,current,{flag:'wx'})
  const began=performance.now()
  try{if(input.error)throw Error(input.error)
    const generated=await twoRound(primary,word,input.source,input.target,input.citations,null,r=>{current.rounds.push(r);write(path,current)},complete,{fallbacks:[fallback]})
    Object.assign(current,generated,{status:'complete',zodPassed:true})
  }catch(error){Object.assign(current,{status:'failed',zodPassed:false,error:error.message})}
  current.elapsedMs=Math.round(performance.now()-began);current.formatRetries=current.rounds.filter(r=>r.attempt===2).length;write(path,current)
  console.log(JSON.stringify({word,status:current.status,calls:current.responses.length,models:current.models,elapsedMs:current.elapsedMs}))
}
ledger.after=await billing(ledger.before.date);write(directory+'/billing.json',ledger)
if(JSON.stringify(before)!==JSON.stringify(fingerprints()))throw Error('Protected files changed')
write(directory+'/summary.json',{finishedAt:new Date().toISOString(),counts,searchCalls:queries.length,queries,billingCalls,zhidaCalls:0,cacheWrites:0,protectedFilesUnchanged:true,deployed:false})
console.log(JSON.stringify({counts,searchCalls:queries.length,complete:true}))
