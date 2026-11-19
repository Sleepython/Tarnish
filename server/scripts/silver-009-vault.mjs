import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { validateContent } from '../src/llm.ts'
import { displayCitation } from '../src/retrievers/types.ts'
const read=p=>JSON.parse(fs.readFileSync(p,'utf8')),write=(p,v)=>fs.writeFileSync(p,JSON.stringify(v,null,2)+'\n')
const dir='verification/silver-009',oldSeeds=read('server/data/vault-cache.json'),inputs=read('verification/vault-regen/inputs.json').inputs
const archive=read('server/data/vault-archive.json'),mapping=[]
if(fs.existsSync(dir+'/vault-final.json'))throw Error('Vault finalization already recorded')
const oldFor=w=>oldSeeds.find(b=>b.front===w)??inputs.find(x=>x.word===w)?.old
function fromResult(data,word,source){
  const input=inputs.find(x=>x.word===word),checked=validateContent(JSON.stringify(data),word,input.citations)
  if(!checked.valid||checked.unknownIds.length)throw Error(word+': '+JSON.stringify(checked))
  const row={...checked.result,id:randomUUID(),frontLang:input.old.frontLang,backLang:input.old.backLang,provider:source,citations:input.citations.map(displayCitation),createdAt:new Date().toISOString(),endorse:0,challenge:0,notes:[]}
  return row
}
const final=[]
for(const word of ['追溯','依赖','诗歌']){const b=oldSeeds.find(b=>b.front===word);if(!b)throw Error('Missing preserved '+word);final.push(b);mapping.push({word,action:'preserved',id:b.id,source:'existing C seed'})}
const c=read('verification/vault-regen-v2/囫囵吞枣.json');if(!c.zodPassed||!c.candidate)throw Error('Missing C')
final.push(c.candidate);mapping.push({word:'囫囵吞枣',action:'selected existing C candidate',id:c.candidate.id,source:'vault-regen-v2'})
for(const word of ['撒娇','雾霭']){const b=oldFor(word);if(!b&&word==='雾霭')continue;if(!b)throw Error('Missing '+word);final.push(b);mapping.push({word,action:'preserved A',id:b.id,source:'historical vault input'})}
for(const word of ['ditto','行至水穷处','气']){const d=read(`verification/vault-mimo/${word}.json`);if(!d.zodPassed)throw Error('Invalid selected '+word);const b=fromResult(d.result,word,'mimo-v2.6-pro');final.push(b);mapping.push({word,action:'selected vault-mimo',id:b.id,source:'vault-mimo'})}
const d=read('verification/vault-regen-v3/serendipity.json')
const parse=s=>JSON.parse(s.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'))
const analysis=parse(d.rounds.find(r=>r.stage==='analysis').content),magic=parse(d.rounds.find(r=>r.stage==='magic').content),picked=magic.candidates[magic.selected]
if(picked.magic!==magic.magic||picked.cost!==magic.cost||picked.lost_index!==magic.selected_lost)throw Error('D selected copy mismatch')
const ser=fromResult({...analysis,magic:picked.magic,cost:picked.cost,selected_lost:picked.lost_index},'serendipity','deepseek-flash')
final.push(ser);mapping.push({word:'serendipity',action:'selected D; failed unselected candidate ignored offline',id:ser.id,source:'vault-regen-v3'})
for(const word of ['时间','曙光','承认','嫁娶','回溯']){const item=read(`${dir}/manual/${word}.json`);if(item.status!=='complete')throw Error('Manual analysis incomplete '+word);final.push(item.bar);mapping.push({word,action:'new analysis plus exact user magic/cost',id:item.bar.id,source:'silver-009/manual'})}
for(const b of final){const old=oldFor(b.front);if(old&&old.id!==b.id&&!archive.some(a=>a.bar.id===old.id))archive.push({bar:old,replacedBy:b.id,archivedAt:new Date().toISOString()})}
if(final.length!==15||new Set(final.map(b=>b.front)).size!==15)throw Error('Final vault count mismatch')
write(dir+'/vault-before.json',oldSeeds)
write('server/data/vault-cache.json',final)
write('server/data/vault-archive.json',archive)
write(dir+'/vault-final.json',{count:final.length,demoCount:4,total:19,mapping,archiveCount:archive.length,cloudWrites:0})
console.log(JSON.stringify({vault:final.length,demos:4,total:19,archive:archive.length}))
