// Five authorized analysis calls; no second round, retrieval, Store, or automatic retry.
import fs from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import { complete, modelConfig, roundSampling, validateContent } from '../src/llm.ts'
import { validateAnalysis } from '../src/two-round.ts'
import { buildMessages } from '../src/prompt.ts'
import { displayCitation } from '../src/retrievers/types.ts'
const dir='verification/silver-009/manual',read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
Object.assign(process.env,dotenv.parse(fs.readFileSync('.env')))
const config={...modelConfig(),sampling:roundSampling().analysis}
const picks=[
  ['时间','银条插进两件事之间，让它们隔开一段时间再发生','使用者失去一段刚过去的记忆'],
  ['曙光','贴近将熄的灯芯或疲惫者的眼睑，驱散困倦与绝望','使用者感到一阵刺骨的寒意'],
  ['承认','银条按在推诿者肩上，他会像扛着重担，直到认下过错','使用者自己也要扛同样的重量片刻'],
  ['嫁娶','贴在新人身上，两人互换嫁与娶的位置','从此再也回不去自己的本家'],
  ['回溯','贴在旧照片上，能回到拍照那一刻看一眼','回来后忘掉照片里一个人的名字'],
]
if(fs.existsSync(dir))throw Error('Existing run; no repeated calls')
fs.mkdirSync(dir,{recursive:true})
const inputs=read('verification/vault-regen/inputs.json').inputs
const protectedPaths=['.env','server/src/prompt.ts','server/data/demo-cache.json','verification/demo-ask-warm.json','verification/demo-ask-repair.json']
const hashes=()=>protectedPaths.map(path=>({path,sha256:createHash('sha256').update(fs.readFileSync(path)).digest('hex')})),before=hashes()
const secrets=[process.env.LLM_API_KEY,process.env.FALLBACK_LLM_API_KEY,process.env.ZHIHU_ACCESS_SECRET].filter(Boolean)
function write(path,data){const s=JSON.stringify(data,null,2)+'\n';if(secrets.some(v=>s.includes(v)))throw Error('Secret in output');fs.writeFileSync(path,s)}
let calls=0,current,path
const send=globalThis.fetch
globalThis.fetch=async(url,init)=>{
  if(url!=='https://api.xiaomimimo.com/v1/chat/completions'||init.method!=='POST'||init.redirect!=='error')throw Error('Unexpected request')
  calls++;const r=await send(url,init),raw=await r.clone().json();current.usage=raw.usage;write(path,current);return r
}
for(const [word,magic,cost]of picks){
  const input=inputs.find(x=>x.word===word);if(!input?.citations.every(c=>c.context))throw Error('Missing cached citations')
  path=dir+'/'+word+'.json';current={word,magic,cost,status:'pending',model:config.model,sampling:config.sampling,citations:input.citations,messages:buildMessages(word,'zh','en',input.citations)}
  write(path,current);const began=performance.now()
  try{
    current.content=await complete(config,current.messages,null);write(path,current)
    current.analysis=validateAnalysis(current.content,word,input.citations)
    const {chosen_lost,...analysis}=current.analysis
    const checked=validateContent(JSON.stringify({...analysis,magic,cost}),word,input.citations)
    if(!checked.valid||checked.unknownIds.length)throw Error('SilverBar validation failed')
    current.bar={...checked.result,id:randomUUID(),frontLang:'zh',backLang:'en',provider:config.model,citations:input.citations.map(displayCitation),endorse:0,challenge:0,notes:[],createdAt:new Date().toISOString()}
    current.status='complete'
  }catch(error){current.status='failed';current.error=error.message}
  current.elapsedMs=Math.round(performance.now()-began);write(path,current)
  console.log(JSON.stringify({word,status:current.status,elapsedMs:current.elapsedMs,error:current.error}))
}
if(JSON.stringify(before)!==JSON.stringify(hashes()))throw Error('Protected files changed')
write(dir+'/summary.json',{calls,model:config.model,searchCalls:0,zhidaCalls:0,secondRoundCalls:0,protectedFiles:before})
