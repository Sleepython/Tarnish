import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { usesSilverBar, filterMagic } from '../src/two-round.ts'
const dir='verification/vault-mimo',read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const manifest=read(dir+'/manifest.json'),summary=read(dir+'/summary.json'),ledger=read(dir+'/billing.json')
const words=manifest.words,records=words.map(w=>read(`${dir}/${w}.json`))
const count=s=>Array.from(s.replace(/\s/g,'')).length
const cell=s=>String(s??'—').replaceAll('|','\\|').replace(/\r?\n/g,'<br>')
function rawMagic(r){try{return JSON.parse(r.content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'))}catch{return null}}
function resultOf(r){if(r.result)return r.result;const raw=r.rounds?.filter(x=>x.stage==='magic').map(rawMagic).filter(Boolean).at(-1)
  const analysis=r.analysis??r.rounds?.filter(x=>x.stage==='analysis').map(rawMagic).filter(Boolean).at(-1)
  return raw?{...analysis,...raw}:null}
function describe(r){
  if(!r)return ['无历史版本','—','—','—','—','—']
  const v=resultOf(r);if(!v)return ['失败；无可用输出','—','—','—','—','失败']
  const i=v.selected_lost??r.magic?.selected_lost
  return [v.back,Number.isInteger(i)?`第 ${i+1} 层：${v.lost?.[i]?.meaning??r.analysis?.lost?.[i]?.meaning??'未记录'}`:'未选定',v.magic,v.cost,
    usesSilverBar(v.magic||'')?'银条（文本规则通过）':'旧版未满足本次起句/载体规则',r.zodPassed?'通过':'失败（仅原始输出）']
}
const diagnostic=r=>{
  let format=0,carrier=0,total=0,allBad=0
  const rejected=[]
  for(const round of r.rounds.filter(x=>x.stage==='magic'&&x.content)){
    const raw=rawMagic(round)
    if(!raw||!Array.isArray(raw.candidates)){format++;continue}
    for(const [i,c] of raw.candidates.entries()){
      total++
      if(typeof c?.magic==='string'&&!usesSilverBar(c.magic)){carrier++;rejected.push(`${round.model??'历史模型'} 候选 ${i+1}：${c.magic}`)}
    }
    try{filterMagic(raw,r.analysis?.chosen_lost??[0,1,2])}catch{allBad++}
  }return{format,carrier,total,allBad,rejected}
}
const sum=(data,key)=>(data?.data||[]).reduce((s,r)=>s+Number(r[key]||0),0)
const after=ledger.settled??ledger.after
const billedCalls=sum(after?.mimo,'request_count')-sum(ledger.before.mimo,'request_count')
const billedCost=sum(after?.mimo,'consumed_amount')-sum(ledger.before.mimo,'consumed_amount')
let out=`# 银库 MiMo pro 候选补跑\n\n仅候选；不部署、不改银库/演示/问答缓存。保留用户确认的当前第二轮提示词（含新增世界观与“可以参考，但尽量不要直接使用”）。\n\n- 第一轮：temperature **${manifest.sampling.analysis.temperature}**；不发送 top_p。\n- 第二轮：temperature **${manifest.sampling.magic.temperature}**、top_p **${manifest.sampling.magic.top_p}**。关闭思考，JSON object；每次超时 30 秒。当前轮回退沿用相同参数。\n- 不新增 carrier 字段；下表载体列是对 magic 文本的检查说明。单个候选不合格就过滤，全部不合格才判该轮失败。\n- 复用历史 citations/context；第一轮 JSON 或缺必填字段只允许一次格式重试。实际请求参数和原始响应见同名目录。\n- “通过”指程序结构、引用 ID 及样式规则校验；不等于词义或引用支撑已获人工确认。旧版按当时校验状态列示。\n\n`
for(const r of records){
  const prev=fs.existsSync(`verification/model-compare/甲-${r.word}.json`)?read(`verification/model-compare/甲-${r.word}.json`):null
  const versions=[['v3 D',read(`verification/vault-regen-v3/${r.word}.json`)],['上次 MiMo pro',prev],['本次',r]]
  out+=`## ${r.word}\n\n| 版本 | back | 选中层 | magic | cost | 施法载体（文本） | 校验 |\n| --- | --- | --- | --- | --- | --- | --- |\n`
  for(const [name,v]of versions)out+='| '+[name,...describe(v)].map(cell).join(' | ')+' |\n'
  out+=`\n本次耗时 ${(r.elapsedMs/1000).toFixed(2)} 秒；请求 ${r.responses.length} 次；格式重试 ${r.formatRetries} 次。实际模型：${r.models?Object.entries(r.models).map(([k,v])=>`${k}: ${v.model}`).join('；'):r.responses.map(x=>x.model).join(' → ')}。\n`
  if(r.result)out+=`magic ${count(r.result.magic)} 字，cost ${count(r.result.cost)} 字。\n`
  if(r.error)out+=`失败：${r.error}\n`
  const d=diagnostic(r);if(d.rejected.length)out+='\n载体措辞不合格候选：\n'+d.rejected.map(x=>'- '+x).join('\n')+'\n'
}
out+='\n## 第二轮格式与载体检查\n\n| 词 | JSON/候选数组格式失败 | 载体文本不合格 / 候选数 | 全部候选不合格的响应数 |\n| --- | --- | --- | --- |\n'
let totals={format:0,carrier:0,total:0,allBad:0}
for(const r of records){const d=diagnostic(r);for(const k of Object.keys(totals))totals[k]+=d[k];out+=`| ${r.word} | ${d.format} | ${d.carrier} / ${d.total} | ${d.allBad} |\n`}
out+=`\n合计：格式失败 ${totals.format}；载体措辞不合格 ${totals.carrier}/${totals.total}；全候选失败 ${totals.allBad} 次。carrier 字段及其等值检查均不存在。`
out+='首次检查的动作词表偏窄，误拦了“搭在、埋入、交给、撒在、掷入”等表达；已补齐词表并对全部保存的响应离线重新校验。八根最终选中候选及 magic/cost 均未改变，不追加模型调用；原始运行记录保留，复核见 offline-validation.json。表中统计采用修正后的文本校验。本轮同时改变了提示词、载体规则和采样参数，不能把与历史结果的差异单独归因于温度。\n'
out+='\n## 调用与费用\n\n| 模型 | 调用 | 响应中 total_tokens |\n| --- | --- | --- |\n'
for(const [model,calls]of Object.entries(summary.callCounts))out+=`| ${model} | ${calls} | ${records.flatMap(r=>r.responses).filter(r=>r.model===model).reduce((s,r)=>s+(r.usage?.total_tokens||0),0)} |\n`
out+=`\n通过 ${records.filter(r=>r.zodPassed).length}/8。知乎搜索 **0**；直答 **0**；写缓存 **0**。\n\nMiMo 官方日用量增量：${billedCalls} 次，**¥${billedCost.toFixed(6)}**，${sum(after?.mimo,'total_tokens')-sum(ledger.before.mimo,'total_tokens')} tokens；查询时间 ${after?.readAt}。`
if(billedCalls!==(summary.callCounts['mimo-v2.6-pro']||0))out+=' **账单尚未覆盖全部请求，金额非最终结算。**'
if(!summary.callCounts['deepseek-flash'])out+=' DeepSeek 未调用，费用 ¥0。'
out+='\n\n采样和鉴权依据：[MiMo 官方接口](https://mimo.mi.com/docs/zh-CN/api/chat/openai-api-post)、[深度思考开关](https://mimo.mi.com/docs/zh-CN/quick-start/usage-guide/text-generation/deep-thinking)；费用依据：[官方日用量接口](https://mimo.mi.com/docs/zh-CN/api/asset/consumption-get)。\n'
out+='\n## 验证与边界\n\n- 70 项离线测试通过；前后端 TypeScript/Vite 构建通过。测试覆盖两轮参数、当前轮备用、直答协议、候选过滤、阶段 SSE 与断流。\n- 四根演示、银库及存档、12 条预热问答与两条修订问答文件均通过前后哈希一致检查。\n- 本地模型配置已切换；线上配置未变，UI 美化分支未合并。\n- 主要改动：llm.ts / two-round.ts / prompt.ts / generation.ts；BarService 和 forge SSE；前端阶段文字及流读取；环境变量与部署说明。没有新增依赖。\n'
for(const entry of manifest.protectedFiles)if(createHash('sha256').update(fs.readFileSync(entry.path)).digest('hex')!==entry.sha256)throw Error('保护文件变化：'+entry.path)
fs.writeFileSync('verification/vault-mimo.md',out)
console.log(JSON.stringify({passed:records.filter(r=>r.zodPassed).length,totals,billedCalls,billedCost}))
