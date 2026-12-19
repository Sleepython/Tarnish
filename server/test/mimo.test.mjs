import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import { twoRound, usesSilverBar, filterMagic } from '../src/two-round.ts'
import { complete, modelConfig, fallbackLlmConfig, roundSampling } from '../src/llm.ts'
import { createRoutes } from '../src/routes.ts'
import { BrowserStore } from '../src/stores/browser.ts'
import { generate } from '../src/generation.ts'
import { ZhihuClient } from '../src/zhihu/client.ts'
import { readForgeStream } from '../../client/src/lib/forge-stream.ts'

const analysis={front:'阶段测试',back:'test',answer:'这是用于测试的词义分析。'.repeat(30),confidence:'low',chosen_lost:[0],
  lost:[{meaning:'缺失的缝隙',cite:[],tangibility:'high',retained:'完全丢失',gap:'不含空间义'},
    {meaning:'共同意思',cite:[],tangibility:'low',retained:'完全保留',gap:''}]}
const effect={magic:'银条贴在书架上，腾出一格空隙',lost_index:0,who_needs_it:'书太多的读者'}
const magic={candidates:[effect,effect],selected:0,selected_lost:0,magic:effect.magic}
const response=data=>Response.json({choices:[{message:{content:JSON.stringify(data)}}]})
const settings={LLM_PROVIDER:'openai_compatible',LLM_BASE_URL:'https://api.xiaomimimo.com/v1',LLM_MODEL:'mimo-v2.6-pro',LLM_API_KEY:'fixture-mimo',LLM_AUTH_HEADER:'api-key',
  ROUND1_TEMPERATURE:'0.5',ROUND2_TEMPERATURE:'1.0',ROUND2_TOP_P:'0.95',
  FALLBACK_LLM_BASE_URL:'https://api.deepseek.com',FALLBACK_LLM_MODEL:'deepseek-flash',FALLBACK_LLM_API_KEY:'fixture-deepseek',FALLBACK_LLM_AUTH_HEADER:'Bearer',
  FALLBACK_PROVIDER:'zhida',RETRIEVER:'local',DEMO_MODE:'false',LIVE_MODE:'false',FORGE_DAILY_LIMIT:'300'}

test('载体只能银条，船/婚书/镜等可作对象；不新增 carrier 字段',()=>{
  for(const text of ['银条浸入水中','盖在被窝里','搁在手腕上','系在腰间','银条夹于信内','银条握于手中'])assert.ok(usesSilverBar(text),text)
  for(const verb of ['贴在','贴近','贴上','放在','放进','按在','按住','夹在','夹进','插在','插进','埋在','埋进','握着','握住','缠在','缠住','敲在','敲击','刻在','刻入','塞在','塞进','搭在','盖在','搁在','压在','压住','系在','垫在','裹在','围在','持','挂在','绑在'])
    assert.ok(usesSilverBar('银条'+verb+'物件上，使字迹清晰'),verb)
  for(const text of ['银条搭在抄写员的笔上，抄写略去重复的段落','银条埋入沙中，掘出者所得皆是宝物','银条交给独行者，其踏出的足迹短时不消','掷入死水中，水气复元重归活流'])assert.ok(usesSilverBar(text),text)
  for(const text of ['银条贴在船头，船逆流前行','放在婚书上，使字迹清晰','银条按在镜上，让倒影清晰','持银条使门框恢复方正','把银条插进泥中，使幼苗生根'])assert.ok(usesSilverBar(text),text)
  for(const text of ['徽章贴在船头，使船前行','用绳缠住手腕，能感到温暖','镜子照向门框，裂缝闭合','银条贴在门上，持符纸施法','银条变成印章，盖下便生效'])assert.equal(usesSilverBar(text),false,text)
  const filtered=filterMagic({candidates:[{...effect,magic:'徽章贴在船头，使船前行'},effect],selected:0},[0])
  assert.equal(filtered.filtering.selectedOriginalIndex,1);assert.ok(!('carrier' in filtered.magic.candidates[0]))
})

test('主备用独立鉴权；默认 MiMo api-key，DeepSeek Bearer；关闭思考和 JSON 参数一致',async t=>{
  const old={...process.env};Object.assign(process.env,settings)
  const calls=[];t.mock.method(globalThis,'fetch',async(url,init)=>{calls.push({url,...init});return response({})})
  try{
    await complete(modelConfig(),[],null);await complete(fallbackLlmConfig(),[],null)
    assert.equal(calls[0].headers['api-key'],'fixture-mimo');assert.equal(calls[0].headers.Authorization,undefined)
    assert.equal(calls[1].headers.Authorization,'Bearer fixture-deepseek');assert.equal(calls[1].headers['api-key'],undefined)
    for(const call of calls){const body=JSON.parse(call.body);assert.deepEqual(body.thinking,{type:'disabled'});assert.deepEqual(body.response_format,{type:'json_object'});assert.equal(body.temperature,0.7)}
    delete process.env.LLM_AUTH_HEADER;assert.equal(modelConfig().authHeader,'api-key')
    process.env.LLM_BASE_URL='https://api.deepseek.com';assert.equal(modelConfig().authHeader,'Bearer')
    assert.doesNotMatch(JSON.stringify([modelConfig(),fallbackLlmConfig()]),/fixture-/)
  }finally{process.env=old}
})

test('魔法轮超时只回退该轮，不重复分析；每次模型留痕',async()=>{
  const old={...process.env};Object.assign(process.env,settings);const calls=[],rounds=[]
  try{
    const request=async(config,messages)=>{
      const stage=JSON.parse(messages[1].content).word?'analysis':'magic';calls.push([config.model,stage])
      assert.deepEqual(config.sampling,stage==='analysis'?{temperature:0.5}:{temperature:1,top_p:0.95})
      if(stage==='analysis')return JSON.stringify(analysis)
      if(config.model==='mimo-v2.6-pro')throw new DOMException('timeout','TimeoutError')
      return JSON.stringify(magic)
    }
    const result=await twoRound(modelConfig(),analysis.front,'zh','en',[],null,r=>rounds.push(r),request,{fallbacks:[fallbackLlmConfig()]})
    assert.deepEqual(calls,[['mimo-v2.6-pro','analysis'],['mimo-v2.6-pro','magic'],['deepseek-flash','magic']])
    assert.equal(result.models.analysis.model,'mimo-v2.6-pro');assert.equal(result.models.magic.model,'deepseek-flash')
    assert.deepEqual(rounds.map(r=>r.model),calls.map(r=>r[0]));assert.equal(rounds[1].error,'timeout')
  }finally{process.env=old}
})

test('分轮采样可配置、边界校验且实际写入兼容请求；生成不调用直答',async t=>{
  const old={...process.env};Object.assign(process.env,settings)
  const bodies=[];t.mock.method(globalThis,'fetch',async(_url,init)=>{bodies.push(JSON.parse(init.body));return response({})})
  try {
    process.env.ROUND1_TEMPERATURE='0.4';process.env.ROUND2_TEMPERATURE='1.2';process.env.ROUND2_TOP_P='0.9'
    for(const sampling of Object.values(roundSampling()))await complete({...modelConfig(),sampling},[],null)
    assert.equal(bodies[0].temperature,0.4);assert.ok(!('top_p' in bodies[0]))
    assert.equal(bodies[1].temperature,1.2);assert.equal(bodies[1].top_p,0.9)
    process.env.ROUND2_TOP_P='2';assert.throws(roundSampling)
    let payload
    const client=new ZhihuClient('fixture',new BrowserStore().searchCache,async(_url,init)=>{payload=JSON.parse(init.body);return response({})})
    await assert.rejects(complete({provider:'zhida',model:'zhida-fast-1p5',base:'https://developer.zhihu.com/v1',sampling:{temperature:1,top_p:0.95}},[],client),/不再调用知乎直答/)
    assert.equal(payload,undefined)
  }finally{process.env=old}
})

test('主备均报错后明确失败，忽略旧 FALLBACK_PROVIDER，不再调用直答',async t=>{
  const old={...process.env};Object.assign(process.env,settings);let z=0;const models=[]
  t.mock.method(globalThis,'fetch',async(_url,init)=>{models.push(JSON.parse(init.body).model);return new Response('',{status:503})})
  try{
    const store=new BrowserStore(),client=new ZhihuClient('fixture',store.searchCache,async()=>response(++z===1?analysis:magic))
    const record=await generate({word:analysis.front,sourceLang:'zh',targetLang:'en'},store,{client,retriever:{search:async()=>[]}})
    assert.deepEqual(models,['mimo-v2.6-pro','deepseek-flash']);assert.equal(z,0);assert.equal(record.result,null)
  }finally{process.env=old}
})

test('POST forge 阶段流来自后端；实际本地 HTTP 接到三个阶段和最终结果',async t=>{
  const old={...process.env};Object.assign(process.env,settings);const nativeFetch=fetch;let calls=0
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(String(url).startsWith('http://127.0.0.1:'))return nativeFetch(url,init)
    calls++;return response(calls===1?analysis:magic)
  })
  const app=express().use('/api',createRoutes(new BrowserStore())),server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  try{
    const stages=[],r=await fetch('http://127.0.0.1:'+server.address().port+'/api/forge',{method:'POST',headers:{'Content-Type':'application/json',Accept:'text/event-stream'},
      body:JSON.stringify({word:analysis.front,sourceLang:'zh',targetLang:'en'})})
    const bar=await readForgeStream(r,s=>stages.push(s))
    assert.deepEqual(stages,['search','analysis','magic']);assert.equal(bar.magic,effect.magic);assert.equal(calls,2)
  }finally{await new Promise(resolve=>server.close(resolve));process.env=old}
})

test('阶段流跨字节、心跳、断流和错误均明确处理',async()=>{
  const encode=new TextEncoder(),bytes=encode.encode(': heartbeat\r\n\r\nevent: stage\r\ndata: {"stage":"magic"}\r\n\r\nevent: result\r\ndata: {"id":"test","front":"词"}\r\n\r\n')
  const response=new Response(new ReadableStream({start(c){for(const byte of bytes)c.enqueue(Uint8Array.of(byte));c.close()}}),{headers:{'Content-Type':'text/event-stream'}})
  const stages=[];assert.equal((await readForgeStream(response,s=>stages.push(s))).front,'词');assert.deepEqual(stages,['magic'])
  for(const [text,message] of [['event: error\ndata: {"error":"失败"}\n\n',/失败/],[': heartbeat\n\n',/连接中断/]])
    await assert.rejects(readForgeStream(new Response(text,{headers:{'Content-Type':'text/event-stream'}}),()=>{}),message)
})
