import fs from 'node:fs'
import { createHash } from 'node:crypto'
const root='verification/prompt-opus',read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const versions=['v1','v2'].filter(v=>fs.existsSync(`${root}/${v}/review.json`))
const cell=x=>String(x??'—').replaceAll('|','\\|').replace(/\r?\n/g,'<br>')
const sum=(d,k)=>(d?.data||[]).reduce((s,r)=>s+Number(r[k]||0),0)
function analysisOf(row){if(row.analysis)return row.analysis
  try{return JSON.parse(row.rounds.findLast(r=>r.stage==='analysis'&&r.content).content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'))}catch{return undefined}}
let report='# Prompt Opus 验证\n\n通过率按一根同时满足四条且程序校验成功计算；四项分数为本次助手逐条复核的判断，不等于独立人工标注。失败和未生成项计入 /8 分母。模型保持 mimo-v2.6-pro，分析 temperature=0.5；魔法 temperature=1.0、top_p=0.95；关闭思考。30 秒超时、逐轮备用及格式重试规则不变。\n\n5 根复用已有 citations/context，3 个新词各搜索一次，Count=10，各获得 5 条；若有 v2，复用完全相同的 8 份输入，不追加搜索。所有候选只保存在 verification，未写银库、演示或问答缓存，未部署。\n'
const globalCalls={},globalScores=[],allTokens={};let searches=0,expense=0,billedRequests=0,deepseekEstimate=0
for(const version of versions){
  const dir=`${root}/${version}`,manifest=read(dir+'/manifest.json'),summary=read(dir+'/summary.json'),review=read(dir+'/review.json'),ledger=read(dir+'/billing.json')
  const rows=manifest.words.map(w=>read(`${dir}/${w}.json`)),scores=[0,0,0,0];let passed=0
  report+=`\n## ${version}\n\n${review.introduction}\n\n| 词 | back | retained 淘汰的层 | 选中层 | gap | who_needs_it | magic | cost | mirror |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n`
  for(const row of rows){
    const a=analysisOf(row),c=row.magic?.candidates[row.magic.selected],i=c?.lost_index
    const rejected=a?.lost.map((l,i)=>({l,i})).filter(({l})=>l.retained==='完全保留').map(({l,i})=>`${i+1}：${l.meaning}`).join('；')||'无'
    report+='| '+[row.word,row.result?.back??a?.back,rejected,Number.isInteger(i)?`${i+1}：${a.lost[i].meaning}`:'无合格最终候选',a?.lost[i]?.gap,c?.who_needs_it,row.result?.magic,row.result?.cost,c?.mirror].map(cell).join(' | ')+' |\n'
  }
  report+='\n| 词 | ① 根植 gap | ② 使用者与困境 | ③ 自身代价且镜像 | ④ 非钱、非限制 | 复核理由 |\n| --- | --- | --- | --- | --- | --- |\n'
  for(const row of rows){const rating=review.words[row.word];if(!rating||rating.checks.length!==4)throw Error('Missing review '+row.word)
    rating.checks.forEach((ok,i)=>{if(ok)scores[i]++});if(row.zodPassed&&rating.checks.every(Boolean))passed++
    report+='| '+[row.word,...rating.checks.map(x=>x?'✓':'✗'),rating.reason].map(cell).join(' | ')+' |\n'
  }
  report+=`\n四条分别通过：① **${scores[0]}/8**；② **${scores[1]}/8**；③ **${scores[2]}/8**；④ **${scores[3]}/8**。四条全通过：**${passed}/8**；程序校验：${rows.filter(r=>r.zodPassed).length}/8。\n`
  globalScores.push({version,passed,scores})
  report+='\n| 词 | 实际模型（分析 / 魔法） | 调用次数 | 格式重试 | 耗时（秒） | 程序校验 |\n| --- | --- | --- | --- | --- | --- |\n'
  for(const row of rows){report+='| '+[row.word,row.models?`${row.models.analysis.model} / ${row.models.magic.model}`:row.responses.map(r=>r.model).join(' → '),row.responses.length,row.formatRetries,(row.elapsedMs/1000).toFixed(2),row.zodPassed?'通过':row.error].map(cell).join(' | ')+' |\n'
    for(const r of row.responses){allTokens[r.model]=(allTokens[r.model]||0)+(r.usage?.total_tokens||0)
      if(r.model==='deepseek-flash'&&r.usage){
        const h=(new Date(r.startedAt).getUTCHours()+8)%24,weekday=new Date(r.startedAt).getUTCDay()
        const multiplier=weekday>0&&weekday<6&&((h>=9&&h<12)||(h>=14&&h<18))?2:1
        deepseekEstimate+=multiplier*((r.usage.prompt_cache_hit_tokens||0)*0.02+(r.usage.prompt_cache_miss_tokens??r.usage.prompt_tokens)+r.usage.completion_tokens*4)/1e6
      }
    }
  }
  if(review.failureModes?.length)report+='\n失败模式：\n'+review.failureModes.map(s=>'- '+s).join('\n')+'\n'
  if(review.v2Changes?.length)report+='\nv2 修改（仅提示词；保留原文快照）：\n'+review.v2Changes.map(s=>'- '+s).join('\n')+'\n'
  const kept=rows.flatMap(r=>analysisOf(r)?.lost||[]).filter(l=>l.retained==='完全保留').length
  report+=`\n第一轮标为“完全保留”的层共 ${kept} 层；这不代表共有义真的不存在，需结合上面的语义评分看误判。\n`
  for(const row of rows){const c=row.magic?.candidates[row.magic.selected];if(c){const n=Array.from(c.who_needs_it.replace(/\s/g,'')).length
    if(n>25)report+=`- ${row.word} 的 who_needs_it 为 ${n} 字，超过提示词建议的 25 字；按要求程序只校验非空，未额外修改校验规则。\n`
  }}
  const settled=ledger.settled||ledger.after,cost=sum(settled,'consumed_amount')-sum(ledger.before,'consumed_amount'),requests=sum(settled,'request_count')-sum(ledger.before,'request_count')
  const received=rows.flatMap(r=>r.responses).filter(r=>r.model==='mimo-v2.6-pro'&&r.usage)
  const tokens=received.reduce((n,r)=>n+r.usage.total_tokens,0),billedTokens=sum(settled,'total_tokens')-sum(ledger.before,'total_tokens')
  report+=`\nMiMo 日用量增量：${requests} 次，¥${cost.toFixed(6)}（查询 ${settled.readAt}）。${requests===summary.counts['mimo-v2.6-pro']?'调用数已对齐。':requests===received.length&&tokens===billedTokens?'次数和 tokens 均与已收到完整 usage 的响应一致；另有一次约 30 秒中断请求，当前日用量未列入。金额为截至查询时的已记账费用，不推断后续是否补记。':'账单尚未与响应对齐。'}\n`
  expense+=cost;billedRequests+=requests;searches+=summary.searchCalls
  for(const [m,n]of Object.entries(summary.counts))globalCalls[m]=(globalCalls[m]||0)+n
  for(const entry of manifest.protectedFiles)if(createHash('sha256').update(fs.readFileSync(entry.path)).digest('hex')!==entry.sha256)throw Error('Protected file changed '+entry.path)
}
report+='\n## 结论与总用量\n\n'
const latest=globalScores.at(-1)
report+=latest.passed>=6?`采用 ${latest.version}；达到至少 6/8 的门槛，停止测试。\n`:`${latest.version} 仍为 ${latest.passed}/8，未达到 6/8；按要求停止，不继续第三版。当前工作树保留 ${latest.version} 供复核，不宣称质量达标。\n`
report+='\n| 模型 | 生成调用 | total_tokens |\n| --- | --- | --- |\n'
for(const [m,n]of Object.entries(globalCalls))report+=`| ${m} | ${n} | ${allTokens[m]||0} |\n`
report+=`\n知乎搜索 **${searches} 次**；直答 **0 次**。MiMo 账单增量合计 **¥${expense.toFixed(6)}**（${billedRequests} 次）。DeepSeek 备用调用按实际返回 usage 与[官方价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)估算 **¥${deepseekEstimate.toFixed(6)}**，并非账户扣款核对值；合计约 **¥${(expense+deepseekEstimate).toFixed(6)}**。搜索消耗开放平台搜索额度，未取得独立人民币账单，不虚构费用。\n\n72 项离线测试通过，前后端构建通过；新增校验覆盖 retained/gap、一至两层选择、四层索引、候选内部字段与前端隔离。已验证受保护缓存文件及 .env 哈希未变。\n\n生产改动仅涉及 prompt.ts、two-round.ts、llm.ts 的层数/索引上限及 generation.ts 的后端记录字段；未改模型、采样、SSE、fallback 或 UI。原始响应与提示词快照按版本保存在同名目录。\n`
fs.writeFileSync('verification/prompt-opus.md',report)
console.log(JSON.stringify({globalScores,globalCalls,searches,expense}))
