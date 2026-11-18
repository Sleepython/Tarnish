import test from 'node:test'
import assert from 'node:assert/strict'
import {models,createTransport} from '../scripts/model-compare-transport.mjs'

test('三个模型各用自己的鉴权头，JSON 模式及关闭思考相同，保存 usage',async()=>{
  for(const config of models.filter(m=>!m.reuse)){
    const seen=[]
    const request=createTransport(config,'fixture-key',r=>seen.push(r),async(url,options)=>{
      assert.equal(url,config.base+'/chat/completions');assert.equal(options.redirect,'error')
      assert.deepEqual(options.headers,{'Content-Type':'application/json',...(config.auth==='api-key'?{'api-key':'fixture-key'}:{Authorization:'Bearer fixture-key'})})
      const body=JSON.parse(options.body)
      assert.equal(body.model,config.model);assert.equal(body.temperature,0.7)
      assert.deepEqual(body.thinking,{type:'disabled'});assert.deepEqual(body.response_format,{type:'json_object'})
      assert.equal(body.tools,undefined)
      return Response.json({id:'fixture',model:config.model,usage:{total_tokens:10},choices:[{finish_reason:'stop',message:{content:'{}'}}]})
    })
    assert.equal(await request(config,[{role:'user',content:'JSON'}]),'{}');assert.equal(seen[0].usage.total_tokens,10)
    assert.doesNotMatch(JSON.stringify(seen),/fixture-key/)
  }
})
test('非白名单地址、模型与认证方式在发送 Key 前拒绝',()=>{
  for(const patch of [{base:'https://evil.invalid'},{base:'https://api.deepseek.com.evil.invalid'},{model:'unknown'},{auth:'unknown'}])
    assert.throws(()=>createTransport({...models[1],...patch},'fixture',()=>{}),/未授权/)
})
