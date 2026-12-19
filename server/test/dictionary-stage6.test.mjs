import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareEvidence,splitCard,stage6Messages,stage6Prompt,validateStage6,Stage6FormatError} from '../src/dictionary-protocol.ts'
import {evaluateStage6,stage6Sampling} from '../src/dictionary-generation.ts'
import {roundSampling} from '../src/llm.ts'
import {emptyDictionary} from '../src/retrievers/forge-evidence.ts'
import {magicPrompt} from '../src/prompt.ts'
import {savedBarSchema} from '../src/cache-demo.ts'
import fs from 'node:fs'
// The private evaluation runner and its budget ledger are not distributed.
const zhihu={id:'-12345678901234567890',source:'local',type:'Answer',author:'测试',question:'测试',url:'https://www.zhihu.com/question/1',context:'知乎原文',excerpt:'知乎原文',votes:1,keywords:[]}
const card=(id,role,text,question)=>({...zhihu,id,source:'dictionary',type:'dictionary',dictionaryRole:role,context:text,excerpt:text,question,author:'Wiktionary'})
const cards=[card('d1','source','source sense; another sense.','原词'),card('d2','target','target sense; target second.','译词「test」的常用义项'),card('d3','target','candidate sense.','候选译词「other」')]
const ev=prepareEvidence([zhihu],cards,'test')
const base={front:'测试',back:'test',confidence:'low',answer:'这里只讨论词义与翻译之间的差别。'.repeat(20),chosen_lost:[0],lost:[
 {meaning:'独特意象',gap:'只剩抽象意思',retained:'完全丢失',tangibility:'high',cite:['z1','d1.1'],back_check:{segments:[],note:'译词卡片未涉及'}},
 {meaning:'保留的意思',gap:'',retained:'完全保留',tangibility:'low',cite:[]}]}
const validate=v=>validateStage6(JSON.stringify(v),'测试','test',ev)
test('段落分割保留引号内分号、句子和归属，编号稳定，每段独立一行',()=>{
 assert.deepEqual(splitCard('sense one; sense two.\n说明：“to hold; to carry”。\n单字义项：\n甲：first。'),['sense one;','sense two.','说明：“to hold; to carry”。','单字义项：\n甲：first。'])
 assert.deepEqual(ev.segments.map(s=>s.id),['d1.1','d1.2','d2.1','d2.2','d3.1'])
 assert.deepEqual(ev.segments.filter(s=>s.selectedBack).map(s=>s.id),['d2.1','d2.2'])
 const messages=stage6Messages('测试','zh','en',ev,'test'),user=JSON.parse(messages[1].content)
 assert.equal(user.citations[0].id,'z1');assert.equal(user.citations[0].excerpt,zhihu.context)
 assert.ok(!messages[1].content.includes(zhihu.id))
 assert.ok(user['词典释义'].every(s=>!s.includes('\n')))
 assert.ok(!stage6Prompt.includes('"dict_quotes":'));assert.ok(!stage6Prompt.includes('必须在 dict_quotes'))
})
test('知乎映射精确保留 int64 字符串；未知 z、原 ID、未知引用严格失败',()=>{
 const out=validate(base)
 assert.deepEqual(out.analysis.lost[0].cite,[zhihu.id,'d1.1'])
 assert.ok(!('back_check' in out.analysis.lost[0]));assert.ok(!('dict_quotes' in out.analysis.lost[0]))
 for(const id of ['z6','z0',zhihu.id,'garbage'])assert.throws(()=>validate({...base,lost:[{...base.lost[0],cite:[id]},base.lost[1]]}),/未知知乎短编号/)
})
test('未知词典段落只删除并记元信息；不再要求/校验 dict_quotes',()=>{
 const out=validate({...base,lost:[{...base.lost[0],cite:['d1.1','d1','d1.99','z1'],dict_quotes:{'d1.1':'不相符也不再校验'}},base.lost[1]]})
 assert.deepEqual(out.analysis.lost[0].cite,['d1.1',zhihu.id])
 assert.deepEqual(out.metadata.droppedDictCites.map(d=>d.id),['d1','d1.99'])
 assert.ok(!out.analysis.lost[0].dict_quotes)
})
test('back_check：有已选译词卡的丢失层缺字段是格式错误；未知/原词/候选词段落不允许',()=>{
 for(const back_check of [undefined,{note:'test'},{segments:[]}])assert.throws(()=>validate({...base,lost:[{...base.lost[0],back_check},base.lost[1]]}),Stage6FormatError)
 for(const id of ['d999.1','d1.1','d3.1'])assert.throws(()=>validate({...base,lost:[{...base.lost[0],back_check:{segments:[id],note:'不涵盖'}},base.lost[1]]}),/不是已选译词/)
 assert.throws(()=>validate({...base,lost:[{...base.lost[0],back_check:{segments:[],note:'随便写'}},base.lost[1]]}),/译词卡片未涉及/)
 const noBack=prepareEvidence([zhihu],cards.filter(c=>c.dictionaryRole==='source'),'test')
 assert.doesNotThrow(()=>validateStage6(JSON.stringify({...base,lost:[{...base.lost[0],back_check:undefined},base.lost[1]]}),'测试','test',noBack))
})
test('gapWarning 仅为元信息；空核对+排他措辞触发，非空核对或无排他措辞不触发',()=>{
 for(const gap of ['只留概念','仅有概念','只剩概念','只指概念','对译的是现代意义']){
  const out=validate({...base,lost:[{...base.lost[0],gap},base.lost[1]]})
  assert.equal(out.metadata.gapWarnings.length,1);assert.equal(out.metadata.gapWarnings[0].gap,gap)
 }
 assert.equal(validate({...base,lost:[{...base.lost[0],gap:'具体意象'},base.lost[1]]}).metadata.gapWarnings.length,0)
 assert.equal(validate({...base,lost:[{...base.lost[0],back_check:{segments:['d2.1'],note:'已有目标义项，未包含意象'}},base.lost[1]]}).metadata.gapWarnings.length,0)
})
test('实验采样 .2，不修改全局配置/普通采样；魔法沿用原配置',()=>{
 const original=roundSampling();assert.equal(stage6Sampling().analysis.temperature,.2)
 assert.deepEqual(stage6Sampling().magic,original.magic);assert.deepEqual(roundSampling(),original)
})
test('实验全链路 mock：缺 back_check 格式重试一次，之后段落引用正常；魔法 prompt 不变',async()=>{
 const config={provider:'openai_compatible',model:'fixture',base:'https://fixture.invalid'},calls=[]
 const entry={word:'test',lang:'en',source:'wiktionary',url:'https://en.wiktionary.org/wiki/test',senses:['target sense'],commonSenses:['target sense']}
 const analysis={...base,lost:[{...base.lost[0],cite:['z1','d1.1']},base.lost[1]]}
 const noCheck={...analysis,lost:analysis.lost.map(({back_check,...l})=>l)}
 const magic={candidates:[{lost_index:0,magic:'持银条让书架多出一格空隙',who_needs_it:'例如收纳书籍'}],selected:0}
 const result=await evaluateStage6({word:'测试',source:'zh',target:'en',citations:[zhihu]},config,config,async(c,m)=>{
   calls.push({c,m});return JSON.stringify([{back:'test'},noCheck,analysis,magic][calls.length-1])
 },()=>{},{lookupForForge:async()=>emptyDictionary(),lookup:async()=>entry})
 assert.equal(result.status,'passed');assert.equal(calls.length,4)
 assert.equal(result.rounds[2].attempt,2)
 assert.deepEqual(calls.map(x=>x.c.sampling.temperature),[.2,.2,.2,1])
 assert.equal(calls[3].m[0].content,magicPrompt)
 assert.equal(result.result.lost[0].cite[0],zhihu.id)
 assert.equal(result.result.citations.find(c=>c.id==='d1.1').excerpt,'target sense')
 assert.ok(result.metadata.backChecks.length);assert.ok(!result.result.lost[0].back_check)
})
test('段落摘录可完整保留到200字；旧引用100字限制不变',()=>{
 const bar=JSON.parse(fs.readFileSync(new URL('../data/demo-cache.json',import.meta.url),'utf8'))[0]
 const long=card('d1.1','source','字'.repeat(150),'词典段落')
 assert.equal(savedBarSchema.safeParse({...bar,citations:[long]}).success,true)
 assert.equal(savedBarSchema.safeParse({...bar,citations:[{...long,id:'d1'}]}).success,false)
 assert.equal(savedBarSchema.safeParse({...bar,citations:[{...long,excerpt:'字'.repeat(201)}]}).success,false)
})
test('阶段6预算最多130请求/1.2元，未知usage占用预留，达到任一边界不再请求',{skip:'Private evaluation runner is not part of the public application'},()=>{
 assert.deepEqual(limits,{maxRequests:130,budgetCny:1.2})
 assert.equal(canRequest(Array.from({length:130},()=>({costCny:0})),0),false)
 assert.equal(canRequest([{costCny:1.2}],0),false)
 assert.equal(canRequest([{costCny:1.16},{reservedCny:.025}],.02),false)
 assert.equal(canRequest([{costCny:.5}],.03),true)
})
