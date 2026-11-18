import fs from 'node:fs'
const directory='verification/model-compare'
const read=path=>JSON.parse(fs.readFileSync(path,'utf8'))
const manifest=read(`${directory}/manifest.json`), summary=read(`${directory}/summary.json`)
const labels=['甲','乙','丙','丁'], {words,mapping}=manifest
const records=Object.fromEntries(labels.map(label=>[label,words.map(word=>read(`${directory}/${label}-${word}.json`))]))
const cell=v=>String(v??'—').replaceAll('|','\\|').replaceAll('\n','<br>')
function raw(record,stage){try{return JSON.parse(record.rounds.filter(r=>r.stage===stage).at(-1)?.content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'))}catch{return undefined}}
function display(record){
  const analysis=record.analysis??raw(record,'analysis'), magic=record.magic??raw(record,'magic')
  const index=record.result?.selected_lost??magic?.selected_lost??(Number.isInteger(analysis?.chosen_lost)?analysis.chosen_lost:undefined)
  return {back:record.result?.back??analysis?.back,meaning:analysis?.lost?.[index]?.meaning?.split(/[。！？]/u)[0],
    magic:record.result?.magic??magic?.magic,cost:record.result?.cost??magic?.cost}
}
const sum=(rows,fn)=>rows.reduce((n,row)=>n+fn(row),0)
const round=v=>Number(v.toFixed(6))
function usageStats(rows){
  const responses=rows.flatMap(r=>r.responses??[]), usages=responses.map(r=>r.usage).filter(Boolean)
  return {totalTokens:sum(usages,u=>u.total_tokens??0),promptTokens:sum(usages,u=>u.prompt_tokens??0),
    completionTokens:sum(usages,u=>u.completion_tokens??0),missing:sum(rows,r=>r.calls??0)-usages.length}
}
function ledgerValue(snapshot,kind,field){
  const rows=kind==='balance'?snapshot?.balance?.balance_infos:snapshot?.[kind]?.data
  if(!Array.isArray(rows))return null
  const cny=rows.filter(r=>r.currency==='CNY')
  if(kind==='balance'&&!cny.length)return null
  return sum(cny,r=>Number(r[field]??0))
}
function delta(ledger,kind,field,reverse=false){
  const b=ledgerValue(ledger.before,kind,field),a=ledgerValue(kind==='usage' && ledger.usageRefresh ? {usage:ledger.usageRefresh}
    : kind==='balance' && ledger.balanceRefresh ? {balance:ledger.balanceRefresh} : ledger.after,kind,field)
  return a===null||b===null?null:round(reverse?b-a:a-b)
}
function tariff(model,rows){
  let amount=0
  for(const response of rows.flatMap(r=>r.responses??[])){
    const u=response.usage;if(!u)return null
    const hit=u.prompt_cache_hit_tokens??u.prompt_tokens_details?.cached_tokens
    if(hit===undefined)return null
    const miss=u.prompt_cache_miss_tokens??u.prompt_tokens-hit
    let rates
    if(model==='deepseek-v4-pro'){
      const time=new Date(new Date(response.startedAt).getTime()+8*3600000)
      const hour=time.getUTCHours(),day=time.getUTCDay()
      const peak=day>=1&&day<=5&&(hour>=9&&hour<12||hour>=14&&hour<18)
      rates=peak?[0.30,9,27]:[0.15,4.5,13.5]
    }else rates=model==='mimo-v2.6-pro'?[0.025,3,6]:[0.02,1,2]
    amount+=(hit*rates[0]+miss*rates[1]+u.completion_tokens*rates[2])/1e6
  }
  return round(amount)
}
const stats=labels.map(label=>{
  const rows=records[label],model=mapping[label],reused=rows.every(r=>r.reusedFrom)
  const common={label,model,passed:rows.filter(r=>r.zodPassed).length,averageSeconds:round(sum(rows,r=>r.elapsedMs)/rows.length/1000),
    generationCalls:reused?0:sum(rows,r=>r.calls),formatRetries:reused?0:sum(rows,r=>r.formatRetries??0),reused}
  if(reused)return {...common,totalTokens:null,actualConsumptionCny:0,cashBalanceDecreaseCny:0,tariffCny:0}
  const ledger=read(`${directory}/${label}-billing.json`),usage=usageStats(rows)
  const mimo=model.startsWith('mimo')
  const ledgerRequests=mimo?delta(ledger,'usage','request_count'):null
  const ledgerTokens=mimo?delta(ledger,'usage','total_tokens'):null
  const balanceDecrease=delta(ledger,'balance','total_balance',true)
  const reconciled=mimo?(ledgerRequests===common.generationCalls
    && (usage.missing?ledgerTokens>=usage.totalTokens:ledgerTokens===usage.totalTokens)):balanceDecrease>0
  const billingFilled=mimo&&reconciled&&usage.missing>0
  const rates=model==='mimo-v2.6-pro'?[0.025,3,6]:[0.02,1,2]
  const billingTariff=billingFilled?round((delta(ledger,'usage','input_cache_hit_tokens')*rates[0]
    +delta(ledger,'usage','input_cache_miss_tokens')*rates[1]+delta(ledger,'usage','output_tokens')*rates[2])/1e6):null
  return {...common,...usage,totalTokens:billingFilled?ledgerTokens:usage.totalTokens,responseTokens:usage.totalTokens,billingFilled,
    tariffCny:billingFilled?billingTariff:usage.missing?null:tariff(model,rows),
    actualConsumptionCny:mimo?(reconciled?delta(ledger,'usage','consumed_amount'):null):(reconciled?balanceDecrease:null),
    postedConsumptionCny:mimo?delta(ledger,'usage','consumed_amount'):balanceDecrease,
    cashBalanceDecreaseCny:delta(ledger,'balance',mimo?'cash_balance':'topped_up_balance',true),
    ledgerRequests,ledgerTokens,reconciled}
})
let md='# 四模型候选盲评\n\n'
md+='四组随机固定标为甲／乙／丙／丁，词义、魔法与代价保留模型原文；选中层只截取原文首句。本文不提供人工复核或推荐。失败行若有可解析输出，也原样列出，仍标记失败；“—”表示未产生或不能解析。\n\n'
md+='一组复用已有结果，其中“追溯”采用 C 版，其余六词采用 v3 的 D 版；其余三组使用相同历史 citations/context 和当前 prompt 新跑。C 版的来源层结构与本轮不同，因此本表是指定历史样本对照，并非四组全部重新运行的严格同条件实验。没有重新搜索，也没有部署或写入银库。\n\n'
md+='首轮 JSON 解析失败／缺必填字段最多重试一次，缺 confidence 自动推算；其余校验失败停止。第二轮逐个过滤不合格候选，优先保留模型选中的合格项，选中项无效或未返回选择索引时，按原始顺序取首个合格项；全部不合格才拒绝，不增加生成调用。JSON 本身无法解析或候选列表结构缺失时仍失败。\n\n'
for(const word of words){
  md+=`## ${word}\n\n| 组别 | back | 选中的丢失层（一句话） | magic | cost | 校验 |\n|---|---|---|---|---|---|\n`
  for(const label of labels){const r=records[label].find(r=>r.word===word),d=display(r)
    const n=r.filtering?.rejected.length??0
    md+=`| ${label} | ${cell(d.back)} | ${cell(d.meaning)} | ${cell(d.magic)} | ${cell(d.cost)} | ${r.zodPassed?'通过'+(n?`（过滤 ${n} 项）`:''):'失败'} |\n`
  }
  md+='\n'
}
md+='## 运行统计\n\n平均耗时按每组全部 7 个词计算，包括失败和格式重试；复用组为原记录耗时。Token 是接口实际返回的用量，包含失败响应和格式重试。\n\n'
md+='| 组别 | 通过率 | 平均耗时 | 总 token | 本次生成调用 | 格式重试 | 实际消费（元） | 现金余额减少（元） |\n|---|---|---|---|---|---|---|---|\n'
const money=value=>value===null?'未核实':value.toFixed(6)
for(const s of stats)md+=`| ${s.label} | ${s.passed}/7（${(s.passed/7*100).toFixed(1)}%） | ${s.averageSeconds.toFixed(2)}s${s.reused?'（历史）':''} | ${s.reused?'历史未记录；本次新增 0':s.totalTokens+(s.billingFilled?`（账单合计；${s.missing} 次超时未返回用量）`:s.missing?`（另 ${s.missing} 次缺少用量）`:'')} | ${s.generationCalls} | ${s.formatRetries} | ${money(s.actualConsumptionCny)}${s.reused?'（本次）':''} | ${money(s.cashBalanceDecreaseCny)} |\n`
md+='\n“实际消费”与“现金余额减少”分开列示，避免把赠金抵扣当成现金支付。用量账单有延迟时不把尚未回填的零值当作免费。余额差是运行区间观测值，受余额小数精度、结算延迟及同账号其他调用影响；未核实项不填估计数冒充实付。\n\n'
md+='| 组别 | 按实际 usage × 官方单价核算（元，非账单） | 账单核对 |\n|---|---|---|\n'
for(const s of stats)md+=`| ${s.label} | ${money(s.tariffCny)} | ${s.reused?'本次无调用；历史 token / 原费用未记录':s.model.startsWith('mimo')?(s.reconciled?(s.billingFilled?`账单 ${s.ledgerRequests} 次覆盖本轮全部请求，总 token 采用账单合计（含超时请求）`:'账单请求数、token 与本轮一致'):`尚未对齐：账单增量 ${s.ledgerRequests??'未知'} 次 / ${s.ledgerTokens??'未知'} token，已入账 ${money(s.postedConsumptionCny)} 元`):'按调用前后总余额及充值余额差记录（余额精度 0.01 元）'} |\n`
md+=`\n本次新增生成调用合计 **${summary.generationCalls} 次**；知乎搜索 **0**，直答 **0**。另有 ${summary.billingCalls + (summary.additionalBillingCalls??0)} 次只读财务查询，不属于生成调用。\n\n`
md+='## 校验记录\n\n这里只记录程序校验，不作内容评价。\n\n'
for(const label of labels)for(const r of records[label])if(!r.zodPassed||r.filtering?.rejected.length){
  md+=`- ${label} · ${r.word}：${r.zodPassed?'通过；过滤记录 '+JSON.stringify(r.filtering):'失败；'+r.error}。\n`
}
md+='\n## 揭晓\n\n| 组别 | 模型 | 来源 |\n|---|---|---|\n'
for(const s of stats)md+=`| ${s.label} | ${s.model} | ${s.reused?'复用 D；追溯复用 C，新增调用 0':'本次生成'} |\n`
md+='\n接口核对日期：2026-11-18（北京时间）。所有新调用使用 JSON object、temperature 0.7、thinking disabled、stream false，不启用工具或联网搜索。Key 仅从本地 .env 读取，没有改写任何 LLM_* 环境变量；MiMo 使用 api-key 请求头，DeepSeek 使用 Bearer。\n\n'
md+='官方依据：[MiMo 结构化输出](https://mimo.mi.com/docs/zh-CN/quick-start/usage-guide/text-generation/structured-output)、[深度思考](https://mimo.mi.com/docs/zh-CN/quick-start/usage-guide/text-generation/deep-thinking)、[接口与鉴权](https://mimo.mi.com/docs/zh-CN/api/chat/openai-api-post)、[用量账单](https://mimo.mi.com/docs/zh-CN/api/asset/consumption-get)、[MiMo 价格](https://mimo.mi.com/docs/en-US/pricing)；[DeepSeek 模型及价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)、[思考模式](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/)、[余额接口](https://api-docs.deepseek.com/api/get-user-balance/)。\n\n'
md+='价格均按百万 token：MiMo pro 缓存命中输入 0.025 元／未命中输入 3 元／输出 6 元，flash 为 0.02／1／2 元；DeepSeek pro 高峰为 0.30／9／27 元，空闲为 0.15／4.5／13.5 元。本轮按各请求北京时间落入的时段核算，最终实付以平台结算为准。\n\n'
md+='63 项离线测试及前后端构建通过。生成前后核对 .env、prompt、演示缓存、银库及档案、问答缓存，内容全部一致。候选和原始轮次、usage、财务快照均保存在 [model-compare/](model-compare/)；未部署、未推送、未合并美化分支。\n'
if(Object.values(mapping).some(model=>md.split('## 揭晓')[0].includes(model)))throw Error('盲评正文泄露模型名')
fs.writeFileSync('verification/model-compare.md',md)
fs.writeFileSync(`${directory}/statistics.json`,JSON.stringify(stats,null,2)+'\n')
console.log(JSON.stringify(stats.map(({label,passed,generationCalls,totalTokens,actualConsumptionCny})=>({label,passed,generationCalls,totalTokens,actualConsumptionCny}))))
