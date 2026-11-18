// 日用量异步入账，仅刷新财务快照，绝不补调生成。
import fs from 'node:fs'
import dotenv from 'dotenv'
const directory='verification/model-compare'
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const manifest=read(`${directory}/manifest.json`),summary=read(`${directory}/summary.json`)
const env=dotenv.parse(fs.readFileSync('.env'))
const date=manifest.startedAt.slice(0,10)
for(const [label,model] of Object.entries(manifest.mapping)){
  if(model==='deepseek-v4-pro'){
    const path=`${directory}/${label}-billing.json`,ledger=read(path)
    const response=await fetch('https://api.deepseek.com/user/balance',{method:'GET',
      headers:{Authorization:'Bearer '+env.LLM_API_KEY},redirect:'error',signal:AbortSignal.timeout(15_000)})
    summary.additionalBillingCalls=(summary.additionalBillingCalls??0)+1
    if(!response.ok)throw Error('财务查询 HTTP '+response.status)
    ledger.balanceRefresh=await response.json();ledger.balanceRefreshedAt=new Date().toISOString()
    fs.writeFileSync(path,JSON.stringify(ledger,null,2)+'\n')
    console.log(JSON.stringify({label,balanceRefreshed:true}))
  }
  if(!model.startsWith('mimo'))continue
  const path=`${directory}/${label}-billing.json`,ledger=read(path)
  const response=await fetch(`https://api.xiaomimimo.com/v1/platform/usage/daily?start_date=${date}&end_date=${date}`,{
    method:'GET',headers:{'api-key':env.MIMO_API_KEY},redirect:'error',signal:AbortSignal.timeout(15_000)})
  summary.additionalBillingCalls=(summary.additionalBillingCalls??0)+1
  if(!response.ok)throw Error('财务查询 HTTP '+response.status)
  const json=await response.json()
  ledger.usageRefresh={data:(json.data??[]).filter(r=>r.name===model).map(({masked_api_key,...row})=>row)}
  ledger.usageRefreshedAt=new Date().toISOString()
  const text=JSON.stringify(ledger,null,2)+'\n'
  if(text.includes(env.MIMO_API_KEY))throw Error('已阻止凭据写入')
  fs.writeFileSync(path,text)
  console.log(JSON.stringify({label,requests:ledger.usageRefresh.data.reduce((n,r)=>n+r.request_count,0)}))
}
fs.writeFileSync(`${directory}/summary.json`,JSON.stringify(summary,null,2)+'\n')
