// Read-only settlement refresh. Never calls generation endpoints.
import fs from 'node:fs'
import dotenv from 'dotenv'
const path='verification/vault-mimo/billing.json',ledger=JSON.parse(fs.readFileSync(path,'utf8'))
const env=dotenv.parse(fs.readFileSync('.env')),date=ledger.before.readAt.slice(0,10)
const response=await fetch(`https://api.xiaomimimo.com/v1/platform/usage/daily?start_date=${date}&end_date=${date}`,{
  method:'GET',redirect:'error',headers:{'api-key':env.MIMO_API_KEY},signal:AbortSignal.timeout(15000)})
if(!response.ok)throw Error('Usage HTTP '+response.status)
const data=await response.json()
ledger.settled={readAt:new Date().toISOString(),mimo:{data:(data.data||[]).filter(r=>r.name==='mimo-v2.6-pro').map(({masked_api_key,...row})=>row)}}
ledger.settlementQueries=(ledger.settlementQueries||0)+1
const text=JSON.stringify(ledger,null,2)+'\n'
if(text.includes(env.MIMO_API_KEY))throw Error('Credential in ledger')
fs.writeFileSync(path,text)
console.log(JSON.stringify(ledger.settled))
