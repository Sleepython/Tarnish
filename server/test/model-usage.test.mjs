import test from 'node:test'
import assert from 'node:assert/strict'
import { complete } from '../src/llm.ts'

const config={provider:'openai_compatible',model:'fixture',base:'https://fixture.invalid',keyEnv:'TEST_MODEL_KEY',telemetry:{round:'analysis',fallback:false,runId:'non-auth-correlation'}}
const messages=[{role:'user',content:'PRIVATE_PROMPT_SENTINEL'}]
for(const mode of ['success','cached','http-error','network-error','malformed','missing-usage'])test(`usage allowlist: ${mode}`,async t=>{
 const previous=process.env.TEST_MODEL_KEY;process.env.TEST_MODEL_KEY='PRIVATE_KEY_SENTINEL'
 t.after(()=>{if(previous===undefined)delete process.env.TEST_MODEL_KEY;else process.env.TEST_MODEL_KEY=previous})
 const lines=[];t.mock.method(console,'log',line=>lines.push(line))
 t.mock.method(globalThis,'fetch',async()=>{
  if(mode==='network-error')throw Error('PRIVATE_ERROR_SENTINEL')
  if(mode==='http-error')return new Response('PRIVATE_HTTP_BODY_SENTINEL',{status:503})
  return Response.json({choices:mode==='malformed'?[]:[{message:{content:'PRIVATE_OUTPUT_SENTINEL'}}],
   ...(mode==='missing-usage'?{}:{usage:{prompt_tokens:120,completion_tokens:30,...(mode==='cached'?{prompt_cache_hit_tokens:80}:{prompt_tokens_details:{cached_tokens:20}})}})})
 })
 const actual={...config,telemetry:{...config.telemetry,fallback:mode==='cached'}}
 if(['http-error','network-error','malformed'].includes(mode))await assert.rejects(complete(actual,messages,undefined))
 else assert.equal(await complete(actual,messages,undefined),'PRIVATE_OUTPUT_SENTINEL')
 assert.equal(lines.length,1);assert.doesNotMatch(lines[0],/PRIVATE_|messages|authorization|api-key/i)
 const row=JSON.parse(lines[0]);assert.equal(row.event,'model_usage');assert.equal(row.round,'analysis')
 assert.equal(row.fallback,mode==='cached');assert.ok(Number.isFinite(Date.parse(row.timestamp)));assert.ok(row.durationMs>=0)
 assert.equal(row.success,!['http-error','network-error','malformed'].includes(mode))
 const unavailable=['http-error','network-error','missing-usage'].includes(mode)
 assert.equal(row.inputTokens,unavailable?null:120);assert.equal(row.outputTokens,unavailable?null:30)
 assert.equal(row.cachedInputTokens,unavailable?null:mode==='cached'?80:20)
})
