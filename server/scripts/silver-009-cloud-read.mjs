// Read-only production inventory and Store path check; no writes or deployment.
import fs from 'node:fs'
import dotenv from 'dotenv'
import { CloudBaseStore } from '../src/stores/cloudbase.ts'
Object.assign(process.env,dotenv.parse(fs.readFileSync('.env')))
fs.mkdirSync('verification/silver-009',{recursive:true})
try {
  const store=new CloudBaseStore(),bars=process.argv.includes('--single')?[await store.getBar('2940c713-f37e-4ff6-88e0-7a587e4de4b2')].filter(Boolean):await store.list()
  const one=bars[0]&&await store.getBar(bars[0].id)
  if(bars.length&&!one)throw Error('Store getBar failed')
  fs.writeFileSync('verification/silver-009/cloud-before.json',JSON.stringify(bars,null,2)+'\n')
  fs.writeFileSync('verification/silver-009/cloud-check.json',JSON.stringify({readAt:new Date().toISOString(),mode:store.mode,count:bars.length,list:true,getBar:!!one,writes:0},null,2)+'\n')
  console.log(JSON.stringify(bars.map(b=>({front:b.front,id:b.id,magic:b.magic,endorse:b.endorse,challenge:b.challenge}))))
}catch(error){
  let message=String(error.message||'')
  for(const [key,value]of Object.entries(process.env))if(/key|secret|token|password/i.test(key)&&value.length>=8)message=message.replaceAll(value,'[REDACTED]')
  const record={readAt:new Date().toISOString(),passed:false,code:error.code||error.name,message:message.slice(0,1000),writes:0}
  fs.writeFileSync('verification/silver-009/cloud-check.json',JSON.stringify(record,null,2)+'\n')
  console.error(JSON.stringify(record));process.exitCode=1
}
process.exit(process.exitCode??0)
