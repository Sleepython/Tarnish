// Retrieval only: preserve the production query/cache/mapping strategy; no generation imports.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import dotenv from 'dotenv'
import { CombinedRetriever } from '../src/retrievers/index.ts'
import { ZhihuClient, ZhihuError } from '../src/zhihu/client.ts'
import { FileCache } from '../src/stores/file.ts'
import { displayCitation } from '../src/retrievers/types.ts'

export const directory='verification/claude-vault'
export const groups=[
  ['zh','en','江湖、面子、内卷、躺平、佛系、加油、上火、人情味、热闹、孝顺、关系、客气、矫情、委屈、心疼、舍不得、将就、折腾、靠谱、接地气、烟火气、意境、留白、知音、乡愁、团圆、风水、中庸、侠、辛苦了、随缘、吃苦、讲究、分寸、情怀、默契、含蓄、破防、摆烂、社恐'],
  ['yue','zh','搵食、得闲、执生、冇眼睇、hea、食咗饭未、唔该、搞掂、扮嘢、抵死、心郁郁、蛇王、湿湿碎、口痕、攰'],
  ['en','zh','awkward、cozy、privacy、mindfulness、vibe、cringe、petrichor、wanderlust、bittersweet、home、closure、empathy、crush、chill、epiphany、solitude、integrity、sophisticated、accountability、fair'],
  ['ja','zh','木漏れ日、物の哀れ、侘び寂び、いただきます、お疲れ様、懐かしい、一期一会、生き甲斐、積ん読、空気を読む'],
  ['it','zh','dolce far niente、sprezzatura、magari、abbiocco、meriggiare'],
  ['other','zh','saudade、schadenfreude、hygge、fernweh、lagom、gezellig、toska、ubuntu、Weltschmerz、mamihlapinatapai'],
]
export const inputs=groups.flatMap(([sourceLang,targetLang,words])=>words.split('、').map(word=>({word,sourceLang,targetLang})))
export function projectCitation(row){
  const {id,type,author,question,url,excerpt,votes,source}=displayCitation(row)
  return{id,type,author,question,url,excerpt,votes,source}
}
export function guardedSender(state,save,send=fetch){
  return async(url,options)=>{
    const u=new URL(url)
    if(u.origin!=='https://developer.zhihu.com'||!['/api/v1/content/zhihu_search','/api/v1/knowledge/search'].includes(u.pathname))throw Error('禁止调用检索之外的接口')
    if(state.stopped)throw new ZhihuError('批量检索已停止',true)
    const search=u.pathname.endsWith('zhihu_search')
    if(search&&state.searchCalls>=300){state.stopped=true;state.stopReason='search-budget';save();throw new ZhihuError('搜索次数达到 300 上限',true)}
    if(search){assert.equal(u.searchParams.get('Count'),'10');state.searchCalls++}else state.knowledgeCalls++
    const event={word:state.current?.word,kind:search?'search':'knowledge',query:search?u.searchParams.get('Query'):state.current?.word,startedAt:new Date().toISOString()}
    state.requests.push(event);save()
    try{
      const response=await send(url,options),text=await response.text()
      event.httpStatus=response.status
      let envelope;try{envelope=JSON.parse(text)}catch{}
      event.code=envelope?.Code??envelope?.error?.code??null
      if(Number(event.code)===30001||response.status===429){state.stopped=true;state.stopReason=Number(event.code)===30001?'30001':'HTTP 429'}
      if(response.status===401||response.status===403){state.stopped=true;state.stopReason='authorization-error'}
      save()
      return new Response(text,{status:response.status,headers:response.headers})
    }catch(error){event.error=error.name==='TimeoutError'?'timeout':'request-failed';save();throw error}
  }
}
async function main(){
  assert.deepEqual(groups.map(g=>g[2].split('、').length),[40,15,20,10,5,10])
  assert.equal(new Set(inputs.map(i=>JSON.stringify(i))).size,100)
  const env=dotenv.parse(fs.readFileSync('.env'))
  assert.ok(env.ZHIHU_ACCESS_SECRET?.trim(),'缺少本地知乎凭据')
  assert.ok(!env.RETRIEVER||env.RETRIEVER==='zhihu','当前检索配置不是知乎')
  if(process.argv.includes('--check')){console.log('100 words in requested order; local credential present; no calls.');return}
  if(fs.existsSync(`${directory}/progress.json`))throw Error('已有导出进度，拒绝重复消耗额度；先检查已有文件')
  fs.mkdirSync(directory,{recursive:true})
  const secrets=Object.entries(env).filter(([k,v])=>/key|secret|token|password/i.test(k)&&v.length>=8).map(([,v])=>v)
  const write=(name,data)=>{
    const text=JSON.stringify(data,null,2)+'\n';assert.ok(!secrets.some(s=>text.includes(s)),'输出含凭据')
    fs.writeFileSync(`${directory}/${name}.tmp`,text);fs.renameSync(`${directory}/${name}.tmp`,`${directory}/${name}.json`)
  }
  const protectedPaths=['.env','server/data/demo-cache.json','server/data/vault-cache.json','server/data/vault-archive.json',
    'server/src/routes.ts','server/src/bar-service.ts','server/src/demo.ts','server/src/bar-normalize.ts','server/src/prompt.ts',
    'server/src/llm.ts','server/src/two-round.ts','server/src/retrievers/index.ts','server/src/retrievers/zhihuSearch.ts',
    'server/src/retrievers/types.ts','server/src/retrievers/keyword-window.ts','server/src/zhihu/client.ts']
  const fingerprint=()=>protectedPaths.map(path=>({path,sha256:createHash('sha256').update(fs.readFileSync(path)).digest('hex')}))
  const before=fingerprint(),pack=[]
  const state={startedAt:new Date().toISOString(),status:'running',completed:0,total:100,current:null,searchCalls:0,knowledgeCalls:0,
    cacheHits:0,logicalQueries:[],requests:[],words:[],stopped:false,stopReason:null,modelCalls:0,zhidaCalls:0,protectedFiles:before}
  const save=()=>write('progress',state)
  write('inputs',inputs);write('citations-pack',pack);save()
  const baseCache=new FileCache(pathToFileURL(process.cwd()+'/server/data/search-cache/'))
  let queryEvent
  const cache={get:async key=>{const value=await baseCache.get(key);if(value){state.cacheHits++;if(queryEvent)queryEvent.cacheHit=true}return value},put:(key,entry)=>baseCache.put(key,entry)}
  const client=new ZhihuClient(env.ZHIHU_ACCESS_SECRET.trim(),cache,guardedSender(state,save))
  for(const name of ['search','knowledge']){
    const original=client[name].bind(client)
    client[name]=async(...args)=>{
      queryEvent={word:state.current.word,kind:name,query:args[0],cacheHit:false};state.logicalQueries.push(queryEvent)
      try{return await original(...args)}finally{queryEvent=undefined;save()}
    }
  }
  const retriever=new CombinedRetriever(client,env.ZHIHU_KB_ID?.trim())
  try{
    for(const input of inputs){
      state.current=input;save();const start=performance.now(),callsBefore=state.searchCalls,hitsBefore=state.cacheHits
      const rows=await retriever.search(input.word,input.sourceLang,input.targetLang,true)
      // A stop caused by authorization errors must also stop the batch, never trigger another request.
      if(state.stopped)break
      const citations=rows.map(projectCitation)
      assert.ok(citations.every(c=>Array.from(c.excerpt).length<=100))
      pack.push({...input,citations});state.completed=pack.length
      const record={...input,citations:citations.length,searchCalls:state.searchCalls-callsBefore,cacheHits:state.cacheHits-hitsBefore,
        elapsedMs:Math.round(performance.now()-start)}
      state.words.push(record)
      // Atomic valid JSON after every word: stronger than the requested 20-word checkpoints.
      write('citations-pack',pack);save();console.log(JSON.stringify(record))
      if(pack.length%20===0)console.log(`CHECKPOINT ${pack.length}/100 searchCalls=${state.searchCalls}`)
    }
    state.status=state.stopped?'stopped':'complete'
  }catch(error){state.status='stopped';state.stopped=true;state.stopReason??=error instanceof ZhihuError&&error.limited?'rate-limit':error.message}
  finally{
    state.finishedAt=new Date().toISOString();state.nextIndex=pack.length
    write('citations-pack',pack);assert.deepEqual(fingerprint(),before);state.protectedFilesUnchanged=true;save()
  }
  console.log(JSON.stringify({status:state.status,completed:state.completed,searchCalls:state.searchCalls,knowledgeCalls:state.knowledgeCalls,
    cacheHits:state.cacheHits,stopReason:state.stopReason,current:state.current}))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error(error.message);process.exitCode=1})
