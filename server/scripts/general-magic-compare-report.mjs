// Offline report only; no manual scores, API requests or modifications to samples.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { directory, usageFee } from './general-magic-compare.mjs'
const read=name=>JSON.parse(fs.readFileSync(`${directory}/${name}.json`,'utf8'))
const manifest=read('manifest'),summary=read('summary'),inputs=read('inputs'),labels=Object.keys(manifest.mapping)
const sample=(label,word)=>read(label+'-'+word)
const order=i=>[...labels.slice(i%8),...labels.slice(0,i%8)]
const cell=value=>String(value??'—').replaceAll('|','\\|').replace(/\r?\n/g,'<br>')
const row=values=>'| '+values.map(cell).join(' | ')+' |'
const parse=text=>{try{return JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'))??{}}catch{return {}}}
function data(r){
  const analysis=r.analysis||parse(r.rounds.find(x=>['single','analysis'].includes(x.stage))?.content||'')
  const raw=parse(r.rounds.find(x=>['single','magic'].includes(x.stage))?.content||'')
  const index=r.magic?.selected_lost??raw.selected_lost??raw.candidates?.[raw.selected]?.lost_index
  const c=r.magic?.candidates[r.magic.selected]??raw.candidates?.[raw.selected]
  let rejected=r.filtering?.rejected
  if(!rejected&&r.error?.startsWith('所有魔法候选均不合格：'))rejected=parse(r.error.slice('所有魔法候选均不合格：'.length))
  const layer=analysis.lost?.[index]
  return{analysis,raw,c,index,layer,rejected:Array.isArray(rejected)?rejected:[]}
}
function usage(r){
  const values=r.rounds.map(round=>usageFee(manifest.mapping[r.label].model,round))
  const known=values.filter(Boolean)
  return{tokens:known.reduce((n,u)=>n+u.tokens,0),fee:known.reduce((n,u)=>n+u.fee,0),missing:values.length-known.length,
    hit:known.reduce((n,u)=>n+u.hit,0),miss:known.reduce((n,u)=>n+u.miss,0),output:known.reduce((n,u)=>n+u.output,0),
    tariffs:[...new Set(known.map(u=>u.tariff))]}
}
const samples=inputs.flatMap(input=>labels.map(label=>sample(label,input.word)))
const requests=[]
for(const input of inputs)for(const label of labels){
  const r=sample(label,input.word),condition=manifest.mapping[label]
  assert.ok(['complete','failed'].includes(r.status))
  assert.equal(r.inputHash,createHash('sha256').update(JSON.stringify(input)).digest('hex'))
  assert.ok(r.rounds.length>0&&r.rounds.length<=(condition.kind==='A'?1:2))
  for(const round of r.rounds){
    requests.push(round.requestNumber)
    assert.deepEqual(round.sampling,round.stage==='analysis'?manifest.sampling.analysis:manifest.sampling.magic)
    const expected=round.stage==='single'?manifest.singlePrompt:round.stage==='analysis'?manifest.systemPrompt:manifest.magicPrompt
    assert.equal(round.messages[0].content,expected)
  }
  if(r.status==='complete')assert.equal(r.result.usageScenario,r.magic.candidates[r.magic.selected].who_needs_it)
}
assert.equal(requests.length,summary.calls)
assert.deepEqual(requests.sort((a,b)=>a-b),Array.from({length:summary.calls},(_,i)=>i+1))
for(const saved of manifest.protectedFiles)assert.equal(createHash('sha256').update(fs.readFileSync(saved.path)).digest('hex'),saved.sha256,saved.path)
const text=['# 通用魔法新版：四模型 × 一轮／两轮', '',
  '使用新版“通用能力 → 不同场景检验 → 铭文”prompt，使用场景单独展示。四个模型、两种流程全部重新运行，共 64 个词／条件样本。沿用八个词及完全相同的历史 citations/context；不重试、不降级、不重新搜索。', '',
  '八个条件随机标为甲至辛，按词轮换顺序；对应关系在文末揭晓。本报告不写人工评分或推荐，保留失败及原始候选，供比较通用能力与场景是否分开。', '',
  '两轮分析未通过时跳过魔法阶段。候选与层号在报告中从 1 开始，原 JSON 从 0 开始。“模型原选”与过滤后的“程序最终”分开标记；未通过全流程的输出不是有效银条。', '',
  '四模型同时运行，每个模型内部严格串行，同词的一轮／两轮先后顺序交替。全部 thinking disabled、JSON object、单次超时 30 秒。一轮及魔法阶段 temperature=1.0、top_p=0.95；两轮分析 temperature=0.5。供应商的实际参数限制见揭晓后说明。', '']
for(const[i,input]of inputs.entries()){
  text.push('## '+input.word,'',row(['组别','back','选中层与 gap','magic 原文','使用场景原文','程序校验／选择','耗时','token']),row(Array(8).fill('---')))
  for(const label of order(i)){
    const r=sample(label,input.word),d=data(r),u=usage(r)
    const chosen=Number.isInteger(d.index)?`第 ${d.index+1} 层：${d.layer?.meaning??'—'}；gap：${d.layer?.gap??'—'}`:'—'
    const selected=r.magic?`模型原选 ${r.filtering.originalSelected===null?'未填':r.filtering.originalSelected+1}；程序最终 ${r.filtering.selectedOriginalIndex+1}`:
      Number.isInteger(d.raw.selected)?`模型原选 ${d.raw.selected+1}；未通过全流程`:'未产生最终选择'
    text.push(row([label,d.analysis.back,chosen,r.magic?.magic??d.raw.magic??d.c?.magic,r.result?.usageScenario??d.c?.who_needs_it,
      (r.status==='complete'?`通过；过滤 ${d.rejected.length} 项`:'失败：'+r.error)+'；'+selected,
      (r.elapsedMs/1000).toFixed(3)+' 秒',u.tokens+(u.missing?`（缺 ${u.missing} 次 usage）`:'')]))
  }
  text.push('',row(['组别','候选','来源层','使用场景 who_needs_it','magic 原文','校验／选择']),row(Array(6).fill('---')))
  for(const label of order(i)){
    const r=sample(label,input.word),d=data(r)
    if(!Array.isArray(d.raw.candidates)||!d.raw.candidates.length){text.push(row([label,'—','—','—','—','未产生可解析候选']));continue}
    for(const[index,c]of d.raw.candidates.entries()){
      const rejected=d.rejected.find(x=>x.index===index)
      let state=rejected?'过滤：'+rejected.issues.join('；'):r.filtering?'通过':'未完成候选校验'
      if(!c||typeof c!=='object')state+='；异常项原文：'+JSON.stringify(c)
      if(index===d.raw.selected)state+='；模型原选'
      if(index===r.filtering?.selectedOriginalIndex)state+='；程序最终'
      text.push(row([label,index+1,Number.isInteger(c?.lost_index)?c.lost_index+1:'—',c?.who_needs_it,c?.magic,state]))
    }
  }
  text.push('')
}
text.push('## 附录：answer 原文','','模型原始分析正文；不附加程序固定魔法尾句。失败输出明确标记。','')
for(const[i,input]of inputs.entries())for(const label of order(i)){
  const r=sample(label,input.word),raw=parse(r.rounds.find(x=>['single','analysis'].includes(x.stage))?.content||'')
  text.push(`### ${input.word} · ${label}${r.status==='complete'?'':'（未通过全流程）'}`,'',typeof raw.answer==='string'?raw.answer:'未取得可解析的 answer。','')
}
const stats=labels.map(label=>{
  const rs=samples.filter(r=>r.label===label),us=rs.map(usage)
  return{label,...manifest.mapping[label],passed:rs.filter(r=>r.status==='complete').length,total:8,
    averageMs:rs.reduce((n,r)=>n+r.elapsedMs,0)/8,calls:rs.reduce((n,r)=>n+r.rounds.length,0),
    tokens:us.reduce((n,u)=>n+u.tokens,0),missingUsage:us.reduce((n,u)=>n+u.missing,0),feeCny:us.reduce((n,u)=>n+u.fee,0),
    cacheHitTokens:us.reduce((n,u)=>n+u.hit,0),cacheMissTokens:us.reduce((n,u)=>n+u.miss,0),outputTokens:us.reduce((n,u)=>n+u.output,0),
    tariffs:[...new Set(us.flatMap(u=>u.tariffs))]}
})
text.push('## 运行汇总','',row(['组别','程序通过率','平均耗时（含失败）','调用数','总 token','usage × 单价（元，非账单）']),row(Array(6).fill('---')))
for(const s of stats)text.push(row([s.label,`${s.passed}/8`,(s.averageMs/1000).toFixed(3)+' 秒',s.calls,
  s.tokens+(s.missingUsage?`（缺 ${s.missingUsage} 次 usage）`:''),s.feeCny.toFixed(8)+(s.missingUsage?'（仅已知用量小计，总额未知）':'')]))
text.push('','程序校验通过率不代表创作质量或语言依据可靠性。抽象程度、适用范围、场景是否真正来自铭文，需另行阅读判断。', '',
  '耗时包括本样本各阶段，含失败；跳过第二轮会拉低均值。两种流程的分析采样和信息可见范围不同，并非只改变调用次数的单因素实验。每个条件只抽样一次，不能据此证明稳定的模型排名。', '',
  '未返回 usage 的请求不按零费用计。费用包括失败响应已返回的用量，仅为 usage × 官方单价，不是账单。', '',
  '## 揭晓','',row(['组别','模型','流程']),row(Array(3).fill('---')))
for(const label of labels){const c=manifest.mapping[label];text.push(row([label,c.model,c.kind==='A'?'A：一轮':'B：两轮']))}
text.push('','### 各模型调用与费用','',row(['模型','调用次数','返回的总 token','费用（元，非账单）']),row(Array(4).fill('---')))
for(const model of manifest.configs.map(c=>c.model)){
  const ss=stats.filter(s=>s.model===model)
  text.push(row([model,ss.reduce((n,s)=>n+s.calls,0),ss.reduce((n,s)=>n+s.tokens,0),ss.reduce((n,s)=>n+s.feeCny,0).toFixed(8)+(ss.some(s=>s.missingUsage)?'（小计，总额未知）':'')]))
}
text.push('',`本次实际调用 ${summary.calls} 次；知乎搜索、直答、重试、回退、应用缓存写入均为 0。未改变生产模型配置、prompt、银库、演示和问答缓存，未部署。`, '',
  'MiMo flash 的雾霭两轮样本在分析请求上达到 30 秒超时，没有取得正文或 usage，故未发起第二轮；其费用未知。其他未通过样本的原始内容和校验原因均保留，不补跑。', '',
  `价格核对日期 ${manifest.checkedOn}。单位为元／百万 token，顺序为命中输入／未命中输入／输出。MiMo Flash：0.02／1／2；MiMo Pro：0.025／3／6，使用实时 API 列的价格。[MiMo 官方价格](${manifest.priceSources.mimo})。`, '',
  `DeepSeek Flash：平时 0.02／1／4，高峰 0.04／2／8；Pro：平时 0.15／4.5／13.5，高峰 0.30／9／27。按每次请求的北京时间起点核算，工作日（节假日除外）09:00–12:00、14:00–18:00 为高峰；本次日期不属于法定节假日。[DeepSeek 官方定价](${manifest.priceSources.deepseek})。`, '',
  `DeepSeek Flash 非思考模式的 top_p 固定 1.0，会忽略所传 0.95；Pro 非思考模式支持该参数。因此请求参数相同不表示 Flash 实际采样完全相同。[DeepSeek 官方说明](${manifest.thinkingSources.deepseek})。MiMo 两款都显式关闭默认开启的思考模式。[MiMo 官方说明](${manifest.thinkingSources.mimo})。`, '',
  '验证：86 项离线测试及前后端构建通过；核对八组输入哈希、请求编号、采样、实际 system 消息、最终场景映射和保护文件哈希。', '',
  '本次 Prompt：[完整文本快照](general-magic-compare/prompts.md)；[运行清单及原始 prompt](general-magic-compare/manifest.json)。一轮机械合并当前两轮规则，仅删除阶段衔接与替换 JSON 信封；未接入应用的一轮流程。', '',
  '原始数据：[64 个样本及 usage](general-magic-compare/)；上一版报告：[三模型对照](one-vs-two-models.md)。','')
fs.writeFileSync('verification/general-magic-compare.md',text.join('\n'))
fs.writeFileSync(`${directory}/prompts.md`,['# 本次实验 Prompt 快照','','## A：一轮 singlePrompt','','```text',manifest.singlePrompt,'```','',
  '## B：第一轮 systemPrompt','','```text',manifest.systemPrompt,'```','','## B：第二轮 magicPrompt','','```text',manifest.magicPrompt,'```',''].join('\n'))
fs.writeFileSync(`${directory}/statistics.json`,JSON.stringify(stats,null,2)+'\n')
fs.writeFileSync(`${directory}/audit.json`,JSON.stringify({samples:samples.length,calls:summary.calls,identicalInputs:true,promptMessagesVerified:true,
  protectedFilesUnchanged:true,selectedScenarioVerified:true,offlineTestsPassed:86,buildPassed:true,searchCalls:0,zhidaCalls:0,cacheWrites:0},null,2)+'\n')
console.log(JSON.stringify(stats,null,2))
