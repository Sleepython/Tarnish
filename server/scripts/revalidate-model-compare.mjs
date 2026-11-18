// 对全部新增响应用同一最终过滤规则离线重验；不更改原文，不发起网络请求。
import fs from 'node:fs'
import {validateAnalysis,filterMagic} from '../src/two-round.ts'
import {validateContent} from '../src/llm.ts'
const directory='verification/model-compare'
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const inputs=read('verification/vault-regen/inputs.json').inputs
const manifest=read(`${directory}/manifest.json`)
globalThis.fetch=()=>{throw Error('离线重验禁止网络')}
const parse=content=>JSON.parse(content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'))
const changes=[]
for(const label of Object.keys(manifest.mapping))for(const word of manifest.words){
  const path=`${directory}/${label}-${word}.json`, record=read(path)
  if(record.reusedFrom)continue
  const previous={status:record.status,zodPassed:record.zodPassed,error:record.error}
  const citations=inputs.find(r=>r.word===word).citations
  try {
    const analysisRound=record.rounds.filter(r=>r.stage==='analysis').at(-1)
    if(!analysisRound?.content)throw Error(record.error??'第一轮没有正文')
    const analysis=validateAnalysis(analysisRound.content,word,citations)
    if(!analysis.chosen_lost.length)throw Error('没有译词完全不具备的合格来源层，停止魔法生成')
    const magicRound=record.rounds.find(r=>r.stage==='magic')
    if(!magicRound?.content)throw Error(record.error??'第二轮没有正文')
    const {magic,filtering}=filterMagic(parse(magicRound.content),analysis.chosen_lost)
    const checked=validateContent(JSON.stringify({...analysis,magic:magic.magic,cost:magic.cost,selected_lost:magic.selected_lost}),word,citations)
    if(!checked.valid)throw Error(checked.issues.join('；'))
    if(checked.unknownIds.length)throw Error('出现未知引用 ID')
    Object.assign(record,{analysis,magic,filtering,result:checked.result,status:'complete',zodPassed:true})
    delete record.error
  }catch(error){record.status='failed';record.zodPassed=false;record.error=error.message}
  if(previous.status!==record.status){record.previousValidation=previous;changes.push({label,word,from:previous.status,to:record.status})}
  record.offlineRevalidated=true
  fs.writeFileSync(path,JSON.stringify(record,null,2)+'\n')
}
fs.writeFileSync(`${directory}/revalidation.json`,JSON.stringify({networkCalls:0,changes},null,2)+'\n')
console.log(JSON.stringify({offlineRevalidation:true,changes}))
