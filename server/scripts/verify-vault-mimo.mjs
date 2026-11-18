// Offline only: retain original responses, validate against final textual carrier rules.
import fs from 'node:fs'
import { filterMagic, validateAnalysis } from '../src/two-round.ts'
import { validateContent } from '../src/llm.ts'
const dir='verification/vault-mimo',read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const inputs=read('verification/vault-regen/inputs.json').inputs
const parse=s=>JSON.parse(s.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'))
const results=[]
for(const word of read(dir+'/manifest.json').words){
  const data=read(`${dir}/${word}.json`),input=inputs.find(r=>r.word===word)
  if(!data.zodPassed){results.push({word,originalPassed:false});continue}
  const analysis=validateAnalysis(data.rounds.findLast(r=>r.stage==='analysis').content,word,input.citations)
  const {magic,filtering}=filterMagic(parse(data.rounds.findLast(r=>r.stage==='magic').content),analysis.chosen_lost)
  const final=validateContent(JSON.stringify({...analysis,magic:magic.magic,cost:magic.cost,selected_lost:magic.selected_lost}),word,input.citations)
  if(!final.valid||final.unknownIds.length)throw Error(word+' offline validation failed')
  if(magic.magic!==data.result.magic||magic.cost!==data.result.cost||magic.selected_lost!==data.result.selected_lost)throw Error(word+' selected candidate changed; review required')
  results.push({word,passed:true,selectedUnchanged:true,originalRejected:data.filtering.rejected,filtering})
}
fs.writeFileSync(dir+'/offline-validation.json',JSON.stringify({note:'Expanded legitimate placement verbs; no paid calls, no selected magic/cost changed; raw responses retained.',results},null,2)+'\n')
console.log(JSON.stringify(results.map(({word,passed,filtering})=>({word,passed,rejected:filtering?.rejected}))))
