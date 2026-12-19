import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {join,sep} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {once} from 'node:events'
import express from 'express'
import SQLite from 'better-sqlite3'
import {createRoutes} from '../src/routes.ts'
import {FileStore} from '../src/stores/file.ts'
import {configureRetrieval} from '../src/retrievers/configured.ts'
import {dictionaryMode} from '../src/dictionary-mode.ts'
import {zhihuAskEnabled,zhihuRetrievalEnabled} from '../src/features.ts'
import {readOAuthConfig} from '../src/auth/oauth.ts'
import {modelConfig,complete,fallbackConfig} from '../src/llm.ts'

const word='离线验证',effect={lost_index:0,magic:'持银条显现两物之间原有的联系',who_needs_it:'修复古物时核对碎片'}
function databases(dir){
 for(const name of ['kaikki-en','kaikki-zh','kaikki-ja','kaikki-it','cedict']){
  const db=new SQLite(join(dir,name+'.sqlite'))
  db.exec('CREATE TABLE entries(word TEXT,lang TEXT,senses TEXT,etymology TEXT,translations TEXT); CREATE INDEX lookup ON entries(lang,word)')
  if(name==='kaikki-en'){
   db.exec('CREATE TABLE reverse_translations(lang TEXT,word TEXT,entry_id INTEGER,sense TEXT)')
   db.prepare('INSERT INTO entries VALUES (?,?,?,?,?)').run('test','en',JSON.stringify([{glosses:['A procedure for checking something.']}]),'','[]')
  }
  if(name==='kaikki-zh')db.prepare('INSERT INTO entries VALUES (?,?,?,?,?)').run(word,'zh',JSON.stringify([{glosses:['test; a connection']}]),'','[]')
  if(name==='cedict')db.exec('CREATE TABLE reverse_tokens(token TEXT,entry_id INTEGER)')
  db.close()
 }
 writeFileSync(join(dir,'version.json'),JSON.stringify({version:'offline-fixture'}))
}

test('所有可选知乎能力默认关闭；旧凭据和旧直答降级选项不能自动打开',async t=>{
 const old={...process.env};t.after(()=>{process.env=old})
 for(const name of ['ZHIHU_RETRIEVAL_ENABLED','ZHIHU_ASK_ENABLED','ZHIHU_OAUTH_ENABLED'])delete process.env[name]
 Object.assign(process.env,{ZHIHU_ACCESS_SECRET:'fixture',ZHIHU_KB_ID:'fixture',FALLBACK_PROVIDER:'zhida',RETRIEVER:'zhihu'})
 assert.equal(zhihuAskEnabled(),false);assert.equal(zhihuRetrievalEnabled(),false)
 assert.equal(readOAuthConfig(),undefined);assert.equal(fallbackConfig(),undefined)
 assert.equal(configureRetrieval(new FileStore()).client,undefined)
 process.env.LLM_PROVIDER='zhida';assert.throws(modelConfig,/停止使用知乎直答/)
 let calls=0
 await assert.rejects(complete({provider:'zhida'},[],{chat:()=>{calls++}}),/不再调用知乎直答/)
 assert.equal(calls,0)
 process.env.ZHIHU_RETRIEVAL_ENABLED='true'
 assert.ok(configureRetrieval(new FileStore()).client,'retrieval remains explicit opt-in')
})

for(const enabled of [false,true])test(`完整 HTTP 刻银/缓存/投票/历史数据；dictionary=${enabled}，所有知乎请求为 0`,async t=>{
 const old={...process.env};const dir=mkdtempSync(join(tmpdir(),'silver-post-contest-'))
 databases(dir)
 Object.assign(process.env,{DEMO_MODE:'false',LIVE_MODE:'false',FORGE_DAILY_LIMIT:'100',DICT_DIR:dir,DICTIONARY_EVIDENCE:String(enabled),
  RETRIEVER:'zhihu',ZHIHU_ACCESS_SECRET:'fixture',ZHIHU_KB_ID:'fixture',LLM_PROVIDER:'openai_compatible',
  LLM_BASE_URL:'https://api.xiaomimimo.com/v1',LLM_MODEL:'mimo-v2.6-pro',LLM_API_KEY:'fixture',FALLBACK_LLM_MODEL:'',FALLBACK_PROVIDER:'zhida'})
 for(const name of ['ZHIHU_RETRIEVAL_ENABLED','ZHIHU_ASK_ENABLED','ZHIHU_OAUTH_ENABLED'])delete process.env[name]
 const nativeFetch=fetch;let modelCalls=0,zhihuCalls=0;const stages=[],usage=[]
 t.mock.method(console,'log',line=>{try{const row=JSON.parse(line);if(row.event==='model_usage')usage.push(row)}catch{}})
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  const host=new URL(url).hostname
  if(host==='127.0.0.1')return nativeFetch(url,init)
  if(host.endsWith('zhihu.com')){zhihuCalls++;throw Error('Zhihu forbidden')}
  assert.equal(host,'api.xiaomimimo.com');modelCalls++
  const body=JSON.parse(init.body),user=JSON.parse(body.messages[1].content)
  let data
  if(body.messages[0].content.startsWith('只选择译词')){stages.push('selection');data={back:'test'}}
  else if(user.chosen_lost){stages.push('magic');data={candidates:[effect,effect],selected:0}}
  else{
   stages.push('analysis')
   const evidence=user['词典释义']?.find(line=>line.includes('原词'))?.match(/^\[([^\]]+)\]/)?.[1]
   data={front:word,back:'test',confidence:'low',lost:[
    {meaning:'可见的联系',cite:evidence?[evidence]:[],retained:'完全丢失',gap:'联系的意象',tangibility:'high',back_check:{segments:[],note:'译词卡片未涉及'}},
    {meaning:'共同的检查含义',cite:[],retained:'完全保留',gap:'',tangibility:'low'}]}
  }
  return Response.json({choices:[{message:{content:JSON.stringify(data)}}]})
 })
 const root=pathToFileURL(dir+sep),store=new FileStore(root)
 const app=express().use('/api',createRoutes(store)),server=app.listen(0,'127.0.0.1');await once(server,'listening')
 const base=`http://127.0.0.1:${server.address().port}/api`
 const call=(path,body,device)=>fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(device?{'X-Silver-Device':device}:{})},...(body?{body:JSON.stringify(body)}:{})})
 try{
  assert.equal(Boolean(await dictionaryMode()),enabled)
  const config=await(await call('/config')).json()
  assert.equal(config.loginEnabled,false);assert.equal(config.askEnabled,false);assert.equal(config.zhihuRetrievalEnabled,false)
  assert.equal((await call('/ask',{barId:'missing',question:'test'})).status,403)
  assert.equal((await call('/auth/login')).status,404)
  assert.equal((await call('/me')).status,404)
  const input={word,sourceLang:'zh',targetLang:'en'}
  const result=await call('/forge',input);assert.equal(result.status,200)
  const bar=await result.json();assert.equal(bar.magic,effect.magic)
  assert.equal(modelCalls,enabled?3:2)
  assert.equal(bar.citations.some(c=>c.source==='dictionary'),enabled)
  const cache=await(await call('/forge',input)).json();assert.equal(cache.fromCache,true)
  assert.equal(modelCalls,enabled?3:2)
  // Existing account votes stay in place; OAuth-off votes use only this device.
  const path=join(dir,'bars',bar.id+'.json'),saved=JSON.parse(readFileSync(path,'utf8'))
  writeFileSync(path,JSON.stringify({...saved,endorse:7,challenge:2,_voters:['zhihu:fixture-user']}))
  const device='12345678-1234-4123-8123-123456789012'
  assert.equal((await call(`/bars/${bar.id}/vote`,{type:'endorse'},device)).status,200)
  assert.equal((await call(`/bars/${bar.id}/vote`,{type:'challenge'},device)).status,409)
  const after=JSON.parse(readFileSync(path,'utf8'))
  assert.equal(after.endorse,8);assert.equal(after.challenge,2);assert.ok(after._voters.includes('zhihu:fixture-user'))
  assert.equal((await call('/bars')).status,200);assert.equal((await call(`/bars/${bar.id}`)).status,200)
  assert.equal(zhihuCalls,0)
  assert.deepEqual(stages,enabled?['selection','analysis','magic']:['analysis','magic'])
  assert.deepEqual(usage.map(row=>row.round),enabled?['select-back','analysis','magic']:['analysis','magic'])
  assert.equal(new Set(usage.map(row=>row.runId)).size,1)
  assert.ok(usage.every(row=>row.fallback===false))
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));process.env=old;rmSync(dir,{recursive:true,force:true})}
})
