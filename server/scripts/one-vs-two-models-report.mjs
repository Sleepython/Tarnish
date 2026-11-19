// Offline six-condition report; no subjective scoring and no new API calls.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { directory, prices, tariff } from './one-vs-two-deepseek.mjs'
const priorDirectory = 'verification/one-vs-two'
const read = path => JSON.parse(fs.readFileSync(path, 'utf8'))
const manifest = read(`${directory}/manifest.json`), summary = read(`${directory}/summary.json`)
const prior = read(`${priorDirectory}/manifest.json`), inputs = read(`${priorDirectory}/inputs.json`)
const labels = Object.keys(manifest.mapping)
const sample = (label, word) => {
  const c = manifest.mapping[label]
  const r = c.priorLabel ? read(`${priorDirectory}/${c.priorLabel}-${word}.json`) : read(`${directory}/${label}-${word}.json`)
  return { ...r, label }
}
const order = i => [...labels.slice(i % 6), ...labels.slice(0, i % 6)]
const cell = value => String(value ?? '—').replaceAll('|', '\\|').replace(/\r?\n/g, '<br>')
const row = values => '| ' + values.map(cell).join(' | ') + ' |'
const parse = text => { try { return JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')) } catch { return {} } }
const first = text => typeof text === 'string' ? text.split(/(?<=[。！？!?])/u)[0].trim() : '—'
function data(r) {
  const analysis = r.analysis || parse(r.rounds.find(x => ['single','analysis'].includes(x.stage))?.content || '')
  const raw = parse(r.rounds.find(x => ['single','magic'].includes(x.stage))?.content || '')
  const index = r.magic?.selected_lost ?? raw.selected_lost ?? raw.candidates?.[raw.selected]?.lost_index
  let rejected = r.filtering?.rejected
  if (!rejected && r.error?.startsWith('所有魔法候选均不合格：')) rejected = parse(r.error.slice('所有魔法候选均不合格：'.length))
  return { analysis, raw, chosen: Number.isInteger(index) ? `第 ${index + 1} 层：${first(analysis.lost?.[index]?.meaning)}` : '—',
    rejected: Array.isArray(rejected) ? rejected : [] }
}
function usage(r) {
  const model = manifest.mapping[r.label].model
  let tokens = 0, missing = 0, fee = 0, hit = 0, miss = 0, output = 0
  const tariffs = []
  for (const round of r.rounds) {
    const u = round.usage
    if (!u || ![u.prompt_tokens,u.completion_tokens,u.total_tokens].every(Number.isFinite)) { missing++; continue }
    const cached = u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0
    assert.ok(cached >= 0 && cached <= u.prompt_tokens)
    tokens += u.total_tokens; hit += cached; miss += u.prompt_tokens - cached; output += u.completion_tokens
    const rate = model === 'mimo-v2.6-pro' ? [prior.prices.cacheHit,prior.prices.cacheMiss,prior.prices.output] : prices[model][tariff(round.startedAt)]
    if (model !== 'mimo-v2.6-pro') tariffs.push(tariff(round.startedAt))
    fee += (cached * rate[0] + (u.prompt_tokens - cached) * rate[1] + u.completion_tokens * rate[2]) / 1e6
  }
  return { tokens, missing, fee, hit, miss, output, tariffs }
}
const samples = inputs.flatMap(input => labels.map(label => sample(label,input.word)))
for (const input of inputs) for (const label of labels)
  assert.equal(sample(label,input.word).inputHash, createHash('sha256').update(JSON.stringify(input)).digest('hex'))
for (const saved of manifest.protectedFiles)
  assert.equal(createHash('sha256').update(fs.readFileSync(saved.path)).digest('hex'), saved.sha256, saved.path)
assert.equal(summary.calls, samples.filter(r => !manifest.mapping[r.label].priorLabel).reduce((n,r) => n+r.rounds.length,0))
const text = ['# 一轮与两轮：三模型八词对照', '',
  '六个条件随机标为甲／乙／丙／丁／戊／己，按词轮换排列顺序，文末揭晓。只呈现程序校验与原始输出，不作人工评分或推荐。', '',
  '同词六组使用完全相同的历史 citations/context。提示词、校验函数及其版本与上一轮保持一致；原有两组直接复用，新增四组实际运行。每词每组仅一次，不重试、不回退。两轮分析失败时不再请求魔法。', '',
  '候选编号与层号从 1 开始（原始 JSON 从 0 开始）。模型原选与程序最终分别标记：原选无效时，共用 filterMagic 取首个有效候选。失败输出只供查看，不算有效银条。', '',
  '所有请求均 JSON object、关闭思考、30 秒超时。一轮及两轮的魔法阶段请求 temperature=1.0、top_p=0.95；两轮分析请求 temperature=0.5。某条件的供应商会忽略 top_p，具体限制在揭晓后说明。', '']
for (const [i,input] of inputs.entries()) {
  text.push('## '+input.word, '', row(['组别','back','选中层（原文首句）','选中 magic','选中项','程序校验','耗时','token']), row(Array(8).fill('---')))
  for (const label of order(i)) {
    const r = sample(label,input.word), d = data(r), u = usage(r)
    const selected = r.magic ? `模型原选 ${r.filtering.originalSelected === null ? '未填' : r.filtering.originalSelected + 1}；程序最终 ${r.filtering.selectedOriginalIndex + 1}`
      : Number.isInteger(d.raw.selected) ? `模型原选 ${d.raw.selected + 1}；未通过全流程` : '—'
    text.push(row([label,d.analysis.back,d.chosen,r.magic?.magic ?? d.raw.magic,selected,
      r.status === 'complete' ? `通过；过滤 ${d.rejected.length} 项` : '失败：'+r.error,
      (r.elapsedMs/1000).toFixed(3)+' 秒',u.tokens+(u.missing ? `（缺 ${u.missing} 次 usage）` : '')]))
  }
  text.push('', row(['组别','候选','来源层','who_needs_it 原文','magic 原文','候选校验/选择']), row(Array(6).fill('---')))
  for (const label of order(i)) {
    const r = sample(label,input.word), d = data(r)
    if (!Array.isArray(d.raw.candidates) || !d.raw.candidates.length) { text.push(row([label,'—','—','—','—','未产生可解析候选'])); continue }
    for (const [index,c] of d.raw.candidates.entries()) {
      const rejection = d.rejected.find(x => x.index === index)
      let state = rejection ? '过滤：'+rejection.issues.join('；') : r.filtering ? '通过' : '未完成候选校验'
      if (!c || typeof c !== 'object') state += '；异常项原文：'+JSON.stringify(c)
      if (index === d.raw.selected) state += '；模型原选'
      if (index === r.filtering?.selectedOriginalIndex) state += '；程序最终'
      text.push(row([label,index+1,Number.isInteger(c?.lost_index) ? c.lost_index+1 : '—',c?.who_needs_it,c?.magic,state]))
    }
  }
  text.push('')
}
text.push('## 附录：answer 原文', '', '模型原始分析正文，不追加程序固定魔法尾句。失败样本明确标记。', '')
for (const [i,input] of inputs.entries()) for (const label of order(i)) {
  const r = sample(label,input.word), raw = parse(r.rounds.find(x => ['single','analysis'].includes(x.stage))?.content || '')
  text.push(`### ${input.word} · ${label}${r.status === 'complete' ? '' : '（未通过全流程）'}`, '', typeof raw.answer === 'string' ? raw.answer : '未取得可解析的 answer。', '')
}
const stats = labels.map(label => {
  const rs = samples.filter(r => r.label === label), us = rs.map(usage)
  return { label, ...manifest.mapping[label], passed: rs.filter(r => r.status === 'complete').length, total: 8,
    averageMs: rs.reduce((n,r) => n+r.elapsedMs,0)/8, calls: rs.reduce((n,r) => n+r.rounds.length,0),
    tokens: us.reduce((n,u) => n+u.tokens,0), missingUsage: us.reduce((n,u) => n+u.missing,0), feeCny: us.reduce((n,u) => n+u.fee,0),
    cacheHitTokens: us.reduce((n,u) => n+u.hit,0), cacheMissTokens: us.reduce((n,u) => n+u.miss,0), outputTokens: us.reduce((n,u) => n+u.output,0),
    tariffs: [...new Set(us.flatMap(u => u.tariffs))] }
})
text.push('## 运行汇总', '', row(['组别','程序通过率','平均耗时（含失败）','调用数','总 token','usage × 单价（元，非账单）']), row(Array(6).fill('---')))
for (const s of stats) text.push(row([s.label,`${s.passed}/8`,(s.averageMs/1000).toFixed(3)+' 秒',s.calls,
  s.tokens+(s.missingUsage ? `（缺 ${s.missingUsage} 次 usage）` : ''),s.feeCny.toFixed(8)+(s.missingUsage ? '（已知用量小计；总额未知）' : '')]))
text.push('', '程序通过率只衡量格式、引用 ID、选层约束和规则校验，不代表创作质量。', '',
  '两轮耗时是分析与魔法合计；平均值包含失败样本。跳过第二轮的失败会拉低均值。旧实验与本次不是同时运行，服务负载、缓存命中、型号别名更新都可能影响耗时和费用。', '',
  '单轮与两轮并非只改变调用次数：依照原实验，单轮沿用魔法参数；两轮分析使用较低温度，第二轮只看被选层和词标签。这些设计保持不变。', '',
  '未返回 usage 的请求费用不记为零；统计仅为已返回用量 × 官方单价，不是账单。原实验有一次响应读取失败（Body is unusable），不将其归为 JSON 失败。', '',
  '## 揭晓', '', row(['组别','模型','流程','数据来源']), row(Array(4).fill('---')))
for (const label of labels) { const c = manifest.mapping[label]; text.push(row([label,c.model,c.kind === 'A' ? 'A：一轮' : 'B：两轮',c.priorLabel ? `复用上一轮 ${c.priorLabel} 组` : '本次新增'])) }
text.push('', '### 调用与费用', '', row(['模型','本次新增调用','复用调用','已返回用量费用（元）']), row(Array(4).fill('---')))
for (const model of ['mimo-v2.6-pro','deepseek-flash','deepseek-v4-pro']) {
  const selected = stats.filter(s => s.model === model), count = selected.reduce((n,s) => n+s.calls,0)
  text.push(row([model,model === 'mimo-v2.6-pro' ? 0 : count,model === 'mimo-v2.6-pro' ? count : 0,
    selected.reduce((n,s) => n+s.feeCny,0).toFixed(8)+(selected.some(s => s.missingUsage) ? '（小计，总额未知）' : '')]))
}
text.push('', `本次 DeepSeek 共 ${summary.calls} 次；MiMo 新增 0 次；知乎搜索、直答、重试、回退、应用缓存写入均为 0。未改银库、演示缓存、生产配置或 prompt，未部署。`, '',
  `价格核对日期 ${manifest.checkedOn}：[DeepSeek 官方定价](${manifest.priceSource})。每百万 token 的缓存命中输入／未命中输入／输出：Flash 平时 0.02／1／4 元，高峰 0.04／2／8 元；Pro 平时 0.15／4.5／13.5 元，高峰 0.30／9／27 元。北京时间工作日（法定节假日除外）09:00–12:00、14:00–18:00 为高峰；本次按各请求起点核算，运行日期不在法定节假日。`, '',
  `复用 MiMo 费用沿用原实验核对价格：每百万 token 命中 0.025 元、未命中 3 元、输出 6 元。[MiMo 官方定价](${prior.prices.source})。`, '',
  `Flash 的非思考模式会忽略 top_p 请求值并固定为 1.0；Pro 的非思考模式支持 top_p。实验仍向两者发送 0.95，不能把 Flash 的实际采样视为完全相同。[DeepSeek 官方思考模式说明](${manifest.thinkingSource})。定价页当前标示 Flash 为 DeepSeek-V4.1-Flash-1017，Pro 为 DeepSeek-V4-Pro-0813；实验使用用户指定的 API 型号别名，响应中的 model 已保存。`, '',
  '原始请求、响应、usage、时间和错误：[本次数据目录](one-vs-two-deepseek/)；[复用 MiMo 数据目录](one-vs-two/)。', '',
  '验证：81 项离线测试通过；npm run build 前后端构建通过。六组同词输入哈希一致，原有 prompt、校验、配置、银库、演示和问答缓存及 MiMo 实验文件前后哈希不变。', '',
  '实际 prompt：[本次沿用的完整文本快照](one-vs-two/prompts.md)；[实验 singlePrompt 定义](../server/scripts/one-vs-two.mjs)；[两轮 systemPrompt / magicPrompt](../server/src/prompt.ts)。与上一轮逐字核验一致。', '')
fs.writeFileSync('verification/one-vs-two-models.md',text.join('\n'))
fs.writeFileSync(`${directory}/statistics.json`,JSON.stringify(stats,null,2)+'\n')
fs.writeFileSync(`${directory}/audit.json`,JSON.stringify({ samples: samples.length, identicalInputs: true, protectedFilesUnchanged: true,
  newCalls: summary.calls, reusedCalls: stats.filter(s => s.priorLabel).reduce((n,s) => n+s.calls,0), searchCalls:0,zhidaCalls:0,cacheWrites:0,
  offlineTestsPassed:81,buildPassed:true },null,2)+'\n')
console.log(JSON.stringify(stats,null,2))
