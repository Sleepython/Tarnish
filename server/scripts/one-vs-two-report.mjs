// Offline report: no network, no scoring and no changes to experiment responses.
import fs from 'node:fs'
const directory='verification/one-vs-two',read=name=>JSON.parse(fs.readFileSync(`${directory}/${name}.json`,'utf8'))
const manifest=read('manifest'),summary=read('summary'),inputs=read('inputs')
const cell=value=>String(value??'—').replaceAll('|','\\|').replace(/\r?\n/g,'<br>')
const row=values=>'| '+values.map(cell).join(' | ')+' |'
const parse=text=>{try{return JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'))}catch{return {}}}
const firstSentence=text=>text?.split(/(?<=[。！？!?])/u)[0]?.trim()||'—'
function data(r){
  const analysis=r.analysis||parse(r.rounds.find(x=>['single','analysis'].includes(x.stage))?.content||'')
  const raw=parse(r.rounds.find(x=>['single','magic'].includes(x.stage))?.content||'')
  const index=r.magic?.selected_lost??raw.selected_lost??raw.candidates?.[raw.selected]?.lost_index
  const chosen=Number.isInteger(index)?`第 ${index+1} 层：${firstSentence(analysis.lost?.[index]?.meaning)}`:'—'
  let rejected=r.filtering?.rejected
  if(!rejected&&r.error?.startsWith('所有魔法候选均不合格：'))rejected=parse(r.error.slice('所有魔法候选均不合格：'.length))
  return {analysis,raw,index,chosen,rejected:Array.isArray(rejected)?rejected:[]}
}
function usage(r){
  let total=0,prompt=0,hit=0,output=0,missing=0
  for(const round of r.rounds){
    const u=round.usage
    if(!u||![u.prompt_tokens,u.completion_tokens,u.total_tokens].every(Number.isFinite)){missing++;continue}
    const cached=u.prompt_tokens_details?.cached_tokens??u.prompt_cache_hit_tokens??0
    if(cached<0||cached>u.prompt_tokens)throw Error('Invalid cached token count')
    total+=u.total_tokens;prompt+=u.prompt_tokens;hit+=cached;output+=u.completion_tokens
  }
  const p=manifest.prices,fee=(hit*p.cacheHit+(prompt-hit)*p.cacheMiss+output*p.output)/p.perTokens
  return{total,prompt,hit,output,missing,fee}
}
const samples=inputs.flatMap(input=>['甲','乙'].map(label=>read(label+'-'+input.word)))
const text=['# 一轮与两轮：八词盲评','',
  '本报告不作人工评分或推荐。两组随机标为甲/乙，按词交替排列；映射在文末揭晓。失败记录也展示可解析的原始输出，不把未通过的内容当作有效结果。','',
  '所有词复用历史 citations/context，同词两组输入哈希一致；没有重新搜索。每组每词只尝试一次，失败不重试、不回退。若分析未通过或无合格来源层，两轮流程不会继续请求魔法，因此 24 次是全部顺利时的上限。','',
  '候选编号与层号在报告中从 1 开始；原始 JSON 索引从 0 开始。“模型原选”和“程序最终”分开标示。程序最终采用共用 filterMagic：原选项有效时保留，否则取首个有效项；并不对场景质量评分。','']
for(const [i,input]of inputs.entries()){
  const order=i%2?['乙','甲']:['甲','乙']
  text.push('## '+input.word,'',row(['组别','back','选中层（原文首句）','选中项','程序校验','耗时','token']),row(['---','---','---','---','---','---','---']))
  for(const label of order){
    const r=read(label+'-'+input.word),d=data(r),u=usage(r)
    const selected=r.magic?`模型原选 ${r.filtering.originalSelected===null?'未填':r.filtering.originalSelected+1}；程序最终 ${r.filtering.selectedOriginalIndex+1}`
      :Number.isInteger(d.raw.selected)?`模型原选 ${d.raw.selected+1}；未通过全流程`:'—'
    text.push(row([label,d.analysis.back,d.chosen,selected,r.status==='complete'?`通过；过滤 ${d.rejected.length} 项`:'失败：'+r.error,
      (r.elapsedMs/1000).toFixed(3)+' 秒',u.total+(u.missing?`（${u.missing} 次未返回 usage）`:'' )]))
  }
  text.push('',row(['组别','候选','来源层','who_needs_it 原文','magic 原文','候选校验/选择']),row(['---','---','---','---','---','---']))
  for(const label of order){
    const r=read(label+'-'+input.word),d=data(r)
    if(!Array.isArray(d.raw.candidates)||!d.raw.candidates.length){text.push(row([label,'—','—','—','—','未产生可解析候选']));continue}
    for(const [index,candidate]of d.raw.candidates.entries()){
      const rejection=d.rejected.find(x=>x.index===index)
      let state=rejection?'过滤：'+rejection.issues.join('；'):r.filtering?'通过':'未完成候选校验'
      if(!candidate||typeof candidate!=='object')state+='；异常项原文：'+JSON.stringify(candidate)
      if(index===d.raw.selected)state+='；模型原选'
      if(index===r.filtering?.selectedOriginalIndex)state+='；程序最终'
      text.push(row([label,index+1,Number.isInteger(candidate?.lost_index)?candidate.lost_index+1:'—',candidate?.who_needs_it,candidate?.magic,state]))
    }
  }
  text.push('')
}
text.push('## 附录：answer 原文','',
  '以下为模型生成的分析正文，不额外加程序的固定魔法尾句；最终通过结果中，该尾句仍由 finishAnswer 添加。若只能从失败响应解析出正文，会明确标注。','')
for(const [i,input]of inputs.entries())for(const label of i%2?['乙','甲']:['甲','乙']){
  const r=read(label+'-'+input.word)
  const raw=parse(r.rounds.find(x=>['single','analysis'].includes(x.stage))?.content||'')
  text.push(`### ${input.word} · ${label}${r.status==='complete'?'':'（未通过全流程）'}`,'',typeof raw.answer==='string'?raw.answer:'未取得可解析的 answer。','')
}
text.push('## 运行汇总','',row(['组别','程序通过率','平均耗时（含失败）','调用数','总 token','usage × 单价（元，非账单）']),row(['---','---','---','---','---','---']))
const stats=[]
for(const label of ['甲','乙']){
  const selected=samples.filter(r=>r.label===label),usages=selected.map(usage)
  const stat={label,passed:selected.filter(r=>r.status==='complete').length,total:8,
    averageMs:selected.reduce((s,r)=>s+r.elapsedMs,0)/8,calls:selected.reduce((s,r)=>s+r.rounds.length,0),
    tokens:usages.reduce((s,u)=>s+u.total,0),missingUsage:usages.reduce((s,u)=>s+u.missing,0),feeCny:usages.reduce((s,u)=>s+u.fee,0)}
  stats.push(stat)
  text.push(row([label,`${stat.passed}/8（${(stat.passed/8*100).toFixed(1)}%）`,(stat.averageMs/1000).toFixed(3)+' 秒',stat.calls,
    stat.tokens+(stat.missingUsage?`（缺 ${stat.missingUsage} 次 usage）`:''),stat.feeCny.toFixed(8)+(stat.missingUsage?'（仅已返回用量的小计，总费用未知）':'')]))
}
text.push('',
  `共 ${summary.calls} 次 MiMo 调用；知乎搜索、直答、回退、重试、应用缓存写入均为 0。没有部署、替换银库或演示缓存。`,
  '', '江湖的一份响应约 30 秒时读取失败，原始错误为 Body is unusable，未取得内容或 usage；不将这次请求归为 JSON 格式失败，也不将其费用记为零。',
  '',`价格核对日期 ${manifest.prices.checkedOn}：[MiMo 官方定价](${manifest.prices.source})。实时 API 每百万 token：缓存命中输入 ¥${manifest.prices.cacheHit}，未命中输入 ¥${manifest.prices.cacheMiss}，输出 ¥${manifest.prices.output}。费用按每次响应的 usage 计算，包含失败响应；不是账单或余额差。未返回 usage 的请求不按零费用计。`,
  '', '两组不是只改变调用次数的严格单因素实验：按要求，单轮使用现行第二轮采样参数，两轮的分析使用现行第一轮参数。单轮可同时看到引用与全部分析，第二轮只收到所选层及原/译词标签；这些是指定实验设计的一部分。',
  '', '78 项离线测试通过，包含机械合并、共用校验、相同摘录以及无重试/回退；第一步前后端构建通过。原始消息、响应、usage、错误均保存在 one-vs-two/。',
  '', '## 揭晓','',row(['组别','流程','模型与采样']),row(['---','---','---']))
for(const label of ['甲','乙'])text.push(row([label,manifest.mapping[label]==='A'?'A：一轮':'B：两轮',
  manifest.mapping[label]==='A'?'mimo-v2.6-pro；temperature 1.0，top_p 0.95':'mimo-v2.6-pro；分析 temperature 0.5；魔法 temperature 1.0、top_p 0.95']))
text.push('', '两组均 thinking disabled、JSON object，单次超时 30 秒。',
  '', 'B 组雾霭的分析未通过选层校验，未请求第二轮，因此实际比预期上限少 1 次调用。',
  '', '实际提示词：[本次运行的可读文本快照](one-vs-two/prompts.md)；[一轮 singlePrompt 定义（仅实验脚本）](../server/scripts/one-vs-two.mjs)；[两轮 systemPrompt / magicPrompt](../server/src/prompt.ts)。运行时原始快照在 [manifest.json](one-vs-two/manifest.json)，包括机械合并的删改清单。','')
fs.writeFileSync('verification/one-vs-two.md',text.join('\n'))
fs.writeFileSync(directory+'/statistics.json',JSON.stringify(stats,null,2)+'\n')
fs.writeFileSync(directory+'/prompts.md',[
  '# 本次实验实际使用的 Prompt', '', '这是运行快照，singlePrompt 的定义仅在实验脚本中，未接入应用流程。', '',
  '## A 组：singlePrompt', '', '```text', manifest.singlePrompt, '```', '',
  '## B 组第一轮：systemPrompt', '', '```text', manifest.systemPrompt, '```', '',
  '## B 组第二轮：magicPrompt', '', '```text', manifest.magicPrompt, '```', '',
].join('\n'))
console.log(JSON.stringify({report:'verification/one-vs-two.md',stats},null,2))
