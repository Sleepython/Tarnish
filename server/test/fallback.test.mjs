import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../src/generation.ts'
import { BrowserStore } from '../src/stores/browser.ts'
import { ZhihuClient } from '../src/zhihu/client.ts'
import { DailyLimitError, reserveForge } from '../src/daily-limit.ts'

const valid = { front: '回退测试', back: 'fallback', confidence: 'low', lost: [
  { meaning: '一层', cite: [] }, { meaning: '二层', cite: [] },
], magic: '相遇', cost: '等待', answer: '验证正文。'.repeat(70) }
const response = content => Response.json({ choices: [{ message: { content } }] })

test('MiMo HTTP/超时/空响应/格式失败只回退当前轮到 DeepSeek，绝不直答', async t => {
  const env = { ...process.env }
  Object.assign(process.env, { LLM_PROVIDER:'openai_compatible', LLM_BASE_URL:'https://api.xiaomimimo.com/v1',
    LLM_MODEL:'mimo-v2.6-pro', LLM_API_KEY:'fixture', FALLBACK_PROVIDER:'zhida', FORGE_DAILY_LIMIT:'100',
    FALLBACK_LLM_MODEL:'deepseek-flash', FALLBACK_LLM_BASE_URL:'https://api.deepseek.com', FALLBACK_LLM_API_KEY:'fixture' })
  try {
    for (const failure of ['http','timeout','blank','zod']) {
      const store = new BrowserStore()
      let primary=0, fallback=0, zhihu=0
      const mock=t.mock.method(globalThis,'fetch',async(url,init)=>{
        const body=JSON.parse(init.body), first=Boolean(JSON.parse(body.messages[1].content).word)
        assert.deepEqual(body.response_format,{type:'json_object'})
        assert.deepEqual(body.thinking,{type:'disabled'})
        if(String(url).includes('xiaomimimo')) {
          primary++
          if(failure==='timeout')throw new DOMException('timeout','TimeoutError')
          if(failure==='http')return new Response('',{status:503})
          return response(failure==='blank'?'   ':'{"front":"回退测试"}')
        }
        assert.equal(new URL(url).hostname,'api.deepseek.com');fallback++
        return response(JSON.stringify(first?{
          front:valid.front,back:valid.back,confidence:valid.confidence,
          lost:valid.lost.map(l=>({...l,tangibility:'high',retained:'完全丢失',gap:'测试理由'})),chosen_lost:[0,1],
        }:{magic:'持银条让两人相遇',selected:0,selected_lost:0,
          candidates:[0,0,1,1].map(lost_index=>({lost_index,who_needs_it:'想见亲人的旅者',magic:'持银条让两人相遇'}))}))
      })
      const client=new ZhihuClient('fixture',store.searchCache,async()=>{zhihu++;throw Error('must not call')})
      const result=await generate({word:valid.front,sourceLang:'zh',targetLang:'en'},store,{client,retriever:{search:async()=>[]}})
      assert.equal(primary,['zod','blank'].includes(failure)?3:2)
      assert.equal(fallback,2);assert.equal(zhihu,0)
      assert.ok(result.result);assert.equal(result.result.provider,'deepseek-flash')
      assert.equal(result.timedOut,false)
      assert.equal(result.attempts.length,1)
      assert.ok(result.attempts[0].rounds.every(r=>r.provider==='openai_compatible'))
      mock.mock.restore()
    }
  }finally{process.env=env}
})

test('旧直答降级配置不生效；每日并发预留不超额；演示缓存不占次数',async t=>{
  const env={...process.env}
  Object.assign(process.env,{LLM_PROVIDER:'openai_compatible',LLM_BASE_URL:'https://api.deepseek.com',
    LLM_MODEL:'deepseek-flash',LLM_API_KEY:'fixture',FALLBACK_PROVIDER:'zhida',FORGE_DAILY_LIMIT:'1'})
  t.mock.method(globalThis,'fetch',async()=>new Response('',{status:500}))
  try{
    const store=new BrowserStore();let calls=0
    const client=new ZhihuClient('fixture',store.searchCache,async()=>{calls++;return Response.json({Code:30001})})
    const record=await generate({word:valid.front,sourceLang:'zh',targetLang:'en'},store,{client,retriever:{search:async()=>[]}})
    assert.equal(calls,0);assert.equal(record.limited,false);assert.equal(record.result,null)
    await assert.rejects(reserveForge(store.forgeCache),DailyLimitError)
    const demo=await generate({word:'居場所',sourceLang:'other',targetLang:'zh'},store,
      {client,retriever:{search:async()=>{throw Error('缓存不应检索')}}})
    assert.equal(demo.result.front,'居場所');assert.equal(demo.fromCache,true)
    const reservations=await Promise.allSettled(Array.from({length:3},()=>reserveForge(new BrowserStore().forgeCache)))
    assert.equal(reservations.filter(r=>r.status==='fulfilled').length,3)
    const concurrentStore=new BrowserStore()
    const sameStore=await Promise.allSettled(Array.from({length:3},()=>reserveForge(concurrentStore.forgeCache)))
    assert.equal(sameStore.filter(r=>r.status==='fulfilled').length,1)
  }finally{process.env=env}
})
