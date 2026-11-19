import test from 'node:test'
import assert from 'node:assert/strict'
import { configs, requestCompletion, evaluate, usageFee } from '../scripts/general-magic-compare.mjs'

test('新版四模型实验正确选择地址与鉴权，关闭思考且保持采样',async()=>{
  for(const c of configs){const round={}
    await requestCompletion({model:c.model,key:'fixture',sampling:{temperature:1,top_p:0.95},messages:[],round,
      fetcher:async(url,options)=>{
        assert.equal(url,c.base+'/chat/completions');assert.equal(options.redirect,'error')
        assert.equal(options.headers[c.auth==='api-key'?'api-key':'Authorization'],c.auth==='api-key'?'fixture':'Bearer fixture')
        const body=JSON.parse(options.body);assert.deepEqual(body.thinking,{type:'disabled'})
        assert.deepEqual(body.response_format,{type:'json_object'});assert.equal(body.temperature,1);assert.equal(body.top_p,0.95)
        assert.equal(body.stream,false);assert.ok(!('tools' in body))
        return Response.json({model:c.model,choices:[{message:{content:'{}'}}],usage:{total_tokens:20}})
      }})
    assert.equal(round.responseModel,c.model);assert.equal(round.usage.total_tokens,20)
  }
})
test('请求失败不重试或降级；范围外模型不会发请求',async()=>{
  let n=0;const fetcher=async()=>{n++;throw Error('offline')}
  await assert.rejects(requestCompletion({model:'mimo-v2.6-flash',key:'fixture',round:{},fetcher}),/offline/)
  await assert.rejects(requestCompletion({model:'other',key:'fixture',round:{},fetcher}),/scope/)
  assert.equal(n,1)
})
test('两组使用同一校验并保留最终候选场景，不增加调用',async()=>{
  const analysis={front:'测试',back:'test',lost:[
    {meaning:'共同义',cite:[],tangibility:'low',retained:'完全保留',gap:''},
    {meaning:'间隔',cite:[],tangibility:'high',retained:'完全丢失',gap:'间隔'}],chosen_lost:[1],answer:'这里是词义与译法的分析。'.repeat(25),confidence:'low'}
  const candidate={lost_index:1,who_needs_it:'例如，整理书架时给新书腾出空位',magic:'银条贴在书架上，腾出一格空隙'}
  const magic={candidates:[{...candidate,magic:'掌心浮现光'},candidate],selected:0}
  for(const kind of ['A','B']){let n=0
    const result=await evaluate(kind,{word:'测试',source:'zh',target:'en',citations:[]},async stage=>{
      n++;return JSON.stringify(stage==='single'?{...analysis,...magic}:stage==='analysis'?analysis:magic)})
    assert.equal(n,kind==='A'?1:2);assert.equal(result.result.usageScenario,candidate.who_needs_it)
    assert.equal(result.filtering.selectedOriginalIndex,1)
  }
})
test('按模型价格、缓存用量与峰时核算；无 usage 不记零',()=>{
  const round={startedAt:'2026-11-19T08:00:00Z',usage:{prompt_tokens:1000,completion_tokens:100,total_tokens:1100,prompt_cache_hit_tokens:500}}
  assert.equal(usageFee('mimo-v2.6-flash',round).fee,(500*.02+500+100*2)/1e6)
  assert.equal(usageFee('deepseek-v4-pro',round).fee,(500*.3+500*9+100*27)/1e6)
  assert.equal(usageFee('mimo-v2.6-pro',{}),null)
})
