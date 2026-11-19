import fs from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { validateAnalysis, filterMagic } from '../src/two-round.ts'
import { validateContent } from '../src/llm.ts'
const root='verification/prompt-opus',read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const inputs=read(root+'/inputs.json').inputs,previous=read('verification/vault-regen/inputs.json').inputs
const parse=s=>JSON.parse(s.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'))
for(const input of inputs.filter(i=>i.origin==='cached'))assert.deepEqual(input.citations,previous.find(i=>i.word===input.word).citations)
const results=[]
for(const version of ['v1','v2']){
  if(!fs.existsSync(`${root}/${version}/summary.json`))continue
  const manifest=read(`${root}/${version}/manifest.json`),summary=read(`${root}/${version}/summary.json`),counts={}
  for(const entry of manifest.protectedFiles)assert.equal(createHash('sha256').update(fs.readFileSync(entry.path)).digest('hex'),entry.sha256,entry.path)
  for(const word of manifest.words){
    const row=read(`${root}/${version}/${word}.json`),input=inputs.find(i=>i.word===word)
    for(const response of row.responses)counts[response.model]=(counts[response.model]||0)+1
    for(const round of row.rounds){assert.deepEqual(round.sampling,manifest.sampling[round.stage]);assert.equal(round.messages[0].content,round.stage==='analysis'?manifest.systemPrompt:manifest.magicPrompt)}
    if(row.zodPassed){
      const analysis=validateAnalysis(row.rounds.findLast(r=>r.stage==='analysis').content,word,input.citations)
      const request=JSON.parse(row.rounds.findLast(r=>r.stage==='magic').messages[1].content)
      assert.deepEqual(request.chosen_lost,analysis.chosen_lost.map(i=>({index:i,meaning:analysis.lost[i].meaning,gap:analysis.lost[i].gap})))
      const filtered=filterMagic(parse(row.rounds.findLast(r=>r.stage==='magic').content),analysis.chosen_lost)
      assert.deepEqual(filtered.magic,row.magic)
      const output=validateContent(JSON.stringify(row.result),word,input.citations)
      assert.ok(output.valid);assert.equal(output.unknownIds.length,0)
      assert.doesNotMatch(JSON.stringify(row.result),/"(?:who_needs_it|mirror)"/)
    }
    results.push({version,word,originalPassed:row.zodPassed,offlineVerified:true})
  }
  assert.deepEqual(counts,summary.counts)
  if(version==='v2')assert.equal(summary.searchCalls,0)
}
fs.writeFileSync(root+'/offline-verification.json',JSON.stringify({checkedAt:new Date().toISOString(),protectedFilesUnchanged:true,cachedInputsUnchanged:true,results},null,2)+'\n')
console.log(JSON.stringify({records:results.length,passed:results.filter(r=>r.originalPassed).length,verified:true}))
