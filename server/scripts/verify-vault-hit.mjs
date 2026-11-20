// Real local HTTP request to the production router, with isolated persistence.
import fs from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import express from 'express'
import { createRoutes } from '../src/routes.ts'
import { FileStore } from '../src/stores/file.ts'

const directory='verification/claude-vault'
if(fs.existsSync(`${directory}/forge-hit.json`))throw Error('Existing verification; refusing a duplicate request')
fs.mkdirSync(directory,{recursive:true})
const files=['server/data/demo-cache.json','server/data/vault-cache.json','server/data/vault-archive.json']
const hash=()=>files.map(file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex'))
const before=hash()
const expected=JSON.parse(fs.readFileSync(files[1],'utf8')).find(b=>b.front==='撒娇'&&b.frontLang==='zh'&&b.backLang==='en')
assert.ok(expected)
process.env.DEMO_MODE='false';process.env.LIVE_MODE='false'
let forbiddenCalls=0
globalThis.fetch=async()=>{forbiddenCalls++;throw Error('External request prohibited in vault-hit verification')}
const temporaryRoot=await mkdtemp(path.join(os.tmpdir(),'silver-vault-hit-'))
const store=new FileStore(pathToFileURL(temporaryRoot+path.sep))
let saves=0;const save=store.save.bind(store);store.save=async bar=>{saves++;return save(bar)}
const app=express();app.use('/api',createRoutes(store))
const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))})
const started=performance.now()
try{
  const reply=await new Promise((resolve,reject)=>{
    const req=http.request({host:'127.0.0.1',port:server.address().port,path:'/api/forge',method:'POST',
      headers:{'Content-Type':'application/json','Accept':'application/json'}},res=>{
      let text='';res.setEncoding('utf8');res.on('data',s=>text+=s);res.on('end',()=>{try{resolve({status:res.statusCode,body:JSON.parse(text)})}catch(e){reject(e)}})
    });req.on('error',reject);req.end(JSON.stringify({word:'撒娇',sourceLang:'zh',targetLang:'en'}))
  })
  const elapsedMs=Number((performance.now()-started).toFixed(2))
  assert.equal(reply.status,200);assert.equal(reply.body.id,expected.id);assert.equal(reply.body.fromCache,true)
  assert.equal(reply.body.cacheReason,'saved');assert.equal(forbiddenCalls,0);assert.deepEqual(hash(),before)
  const record={checkedAt:new Date().toISOString(),input:{word:'撒娇',sourceLang:'zh',targetLang:'en'},httpStatus:reply.status,
    elapsedMs,id:reply.body.id,fromCache:reply.body.fromCache,cacheReason:reply.body.cacheReason,
    externalCalls:forbiddenCalls,generationCalls:0,searchCalls:0,isolatedStoreSaveCalls:saves,
    environment:'Production Express router on localhost, DEMO_MODE=false, LIVE_MODE=false; temporary FileStore, not cloud or application data.',
    applicationVaultFilesUnchanged:true}
  fs.writeFileSync(`${directory}/forge-hit.json`,JSON.stringify(record,null,2)+'\n')
  console.log(JSON.stringify(record))
}finally{await new Promise(resolve=>server.close(resolve))}
