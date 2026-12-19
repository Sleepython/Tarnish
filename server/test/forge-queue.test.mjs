import test from 'node:test'
import assert from 'node:assert/strict'
import {ForgeQueue,ForgeQueueTimeout,forgeMaxConcurrent,forgeQueue} from '../src/forge-queue.ts'
import {generate} from '../src/generation.ts'
import {MemoryCache} from '../src/stores/browser.ts'
import {CombinedRetriever} from '../src/retrievers/index.ts'

test('FIFO、全站容量、人数更新、释放幂等',async()=>{
 const q=new ForgeQueue(()=>2),order=[],counts=[]
 const a=await q.acquire(),b=await q.acquire()
 const c=q.acquire(n=>counts.push(n)).then(release=>{order.push('c');return release})
 const d=q.acquire().then(release=>{order.push('d');return release})
 assert.deepEqual(counts,[2,2]);a();a()
 const releaseC=await c;assert.deepEqual(order,['c'])
 b();const releaseD=await d;assert.deepEqual(order,['c','d']);releaseC();releaseD()
})
test('排队60秒超时删除等待者，不抢占、不堵塞后续',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
 const q=new ForgeQueue(()=>1),release=await q.acquire(),waiting=q.acquire()
 const rejected=assert.rejects(waiting,ForgeQueueTimeout)
 t.mock.timers.tick(60_000);await rejected
 release();const next=await q.acquire();next()
})
test('无效并发配置回到4，正整数生效',()=>{
 const old=process.env.FORGE_MAX_CONCURRENT
 try{for(const raw of ['', '0','-1','NaN','1.2']){process.env.FORGE_MAX_CONCURRENT=raw;assert.equal(forgeMaxConcurrent(),4)}
 process.env.FORGE_MAX_CONCURRENT='8';assert.equal(forgeMaxConcurrent(),8)
 }finally{if(old===undefined)delete process.env.FORGE_MAX_CONCURRENT;else process.env.FORGE_MAX_CONCURRENT=old}
})
test('生成缓存不排队；检索/每日限额失败也释放名额',async()=>{
 const names=['FORGE_MAX_CONCURRENT','DEMO_MODE','DICTIONARY_EVIDENCE','FORGE_DAILY_LIMIT','LLM_PROVIDER','FALLBACK_PROVIDER','LIVE_MODE']
 const old=Object.fromEntries(names.map(k=>[k,process.env[k]]))
 try{
  Object.assign(process.env,{FORGE_MAX_CONCURRENT:'1',DEMO_MODE:'false',DICTIONARY_EVIDENCE:'false',FORGE_DAILY_LIMIT:'100',LLM_PROVIDER:'openai_compatible',FALLBACK_PROVIDER:'',LIVE_MODE:'false'})
  const held=await forgeQueue.acquire(),events=[]
  try{
   const cache={get:async()=>({data:{result:null},expiresAt:Date.now()+10000}),put:async()=>assert.fail('cache hit must not write')}
   const record=await generate({word:'队列缓存测试',sourceLang:'zh',targetLang:'en'},{forgeCache:cache},{retriever:{search:async()=>assert.fail('cache hit must not search')}},undefined,undefined,undefined,e=>events.push(e))
   assert.equal(record.fromCache,true);assert.deepEqual(events,[])
  }finally{held()}
  const store={forgeCache:new MemoryCache()},input={word:'队列异常测试',sourceLang:'zh',targetLang:'en'}
  await assert.rejects(generate(input,store,{retriever:{search:async()=>{throw Error('mock search failure')}}}),/mock search failure/)
  const free=await forgeQueue.acquire();free()
  process.env.FORGE_DAILY_LIMIT='0'
  await assert.rejects(generate(input,{forgeCache:new MemoryCache()},{retriever:{search:async()=>assert.fail('daily limit must stop search')}}),/今天/)
  const again=await forgeQueue.acquire();again()
 }finally{for(const k of names)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k]}
})
test('多个检索器共享搜索并发1，失败不会锁死',async()=>{
 let active=0,peak=0,calls=0
 const client={search:async()=>{calls++;active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,2));active--;return {Items:[]}}}
 await Promise.all(['one','two','three'].map(w=>new CombinedRetriever(client).search(w)))
 assert.equal(peak,1);assert.equal(calls,9)
})
