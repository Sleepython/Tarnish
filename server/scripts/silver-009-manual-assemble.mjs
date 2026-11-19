// Offline assembly: user selected magic/cost, so automatic layer selection is not adopted.
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { finishAnswer, validateContent } from '../src/llm.ts'
import { displayCitation } from '../src/retrievers/types.ts'
for(const word of ['时间','曙光','承认','嫁娶','回溯']){
  const path=`verification/silver-009/manual/${word}.json`,r=JSON.parse(fs.readFileSync(path,'utf8'))
  if(r.status==='complete')continue
  const raw=JSON.parse(r.content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'))
  const {chosen_lost,selected_lost,...analysis}=raw
  const checked=validateContent(JSON.stringify({...analysis,answer:finishAnswer(analysis.answer,r.magic),magic:r.magic,cost:r.cost}),word,r.citations)
  if(!checked.valid||checked.unknownIds.length)throw Error(word+' final validation failed')
  r.initialValidationError=r.error;delete r.error;r.analysis=raw
  r.assemblyNote='仅取用户要求的分析字段；不采用自动选层。固定魔法尾句加入后按最终 SilverBar 校验，不补写分析、不重试模型。'
  r.bar={...checked.result,id:randomUUID(),frontLang:'zh',backLang:'en',provider:r.model,citations:r.citations.map(displayCitation),endorse:0,challenge:0,notes:[],createdAt:new Date().toISOString()}
  r.status='complete';fs.writeFileSync(path,JSON.stringify(r,null,2)+'\n');console.log(word+' final SilverBar passed')
}
