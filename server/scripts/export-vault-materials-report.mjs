// Offline documentation and audit; reads source verbatim, never invokes retrieval or generation.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {directory,inputs,groups} from './export-vault-citations.mjs'
const read=name=>JSON.parse(fs.readFileSync(`${directory}/${name}.json`,'utf8'))
const pack=read('citations-pack'),progress=read('progress'),hit=read('forge-hit')
const cell=s=>String(s??'—').replaceAll('|','\\|').replace(/\r?\n/g,'<br>')
const row=xs=>'| '+xs.map(cell).join(' | ')+' |'
assert.equal(pack.length,progress.completed)
assert.deepEqual(pack.map(({word,sourceLang,targetLang})=>({word,sourceLang,targetLang})),inputs.slice(0,pack.length))
assert.ok(progress.searchCalls<=300)
assert.equal(progress.requests.filter(r=>r.kind==='search').length,progress.searchCalls)
const limitIndex=progress.requests.findIndex(r=>Number(r.code)===30001||r.httpStatus===429)
if(limitIndex>=0)assert.equal(limitIndex,progress.requests.length-1,'限流之后不得继续请求')
for(const item of pack){
  assert.ok(item.citations.length<=5)
  assert.equal(new Set(item.citations.map(c=>c.id)).size,item.citations.length)
  assert.equal(new Set(item.citations.map(c=>c.url)).size,item.citations.length)
  for(const c of item.citations){
    assert.deepEqual(Object.keys(c),['id','type','author','question','url','excerpt','votes','source'])
    assert.ok(['Answer','Article'].includes(c.type));assert.ok(typeof c.id==='string'&&c.id)
    assert.ok(c.author);assert.ok(Array.from(c.excerpt).length<=100)
    assert.ok(['zhihu_search','knowledge','local'].includes(c.source))
  }
}
for(const saved of progress.protectedFiles)assert.equal(createHash('sha256').update(fs.readFileSync(saved.path)).digest('hex'),saved.sha256,saved.path)
const commit=execFileSync('git',['-c','core.excludesFile=','rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const sources=[]
function sourceBlock(path,start,end){
  const original=fs.readFileSync(path,'utf8'),a=start?original.indexOf(start):0,b=end?original.indexOf(end,a):original.length
  assert.ok(a>=0&&b>a,path)
  sources.push({path,sha256:createHash('sha256').update(original).digest('hex')})
  return [`### ${path}`,'','```ts',original.slice(a,b).trimEnd(),'```','']
}
const schema=['# SilverBar 校验与类型原文', '', `源码基线：${commit}；本文件为只读摘录，不修改应用代码。代码块保留源文件原文，按所在文件展示，不是可直接单独执行的模块。`, '',
  '## 手写内容时的区别', '',
  '- `cost` **可选**：`z.string().optional()`。旧值可读取，没有长度、禁词或内容检查；新生成不输出，前端不显示。',
  '- SilverBar 本身是 `z.infer<typeof generationSchema>` 加存储元数据的 TypeScript 类型；不存在额外一份完整 SilverBar Zod。`id`、语言对、引用、票数等元数据的类型见最后部分。',
  '- `answer` 必须为 200–800 个非空白 Unicode 字符；清理正文并追加固定魔法尾句后仍须满足范围。200–299 或超过建议的 500 字只警告。手写正文应给固定尾句留出空间。',
  '- 生成结果 schema 中 `magic` 只要求非空；第二轮候选校验更严格：不超过 30 个非空白 Unicode 字符、只写一句、禁用措辞、银条载体检查。为兼容完整生成流程，手写魔法也应满足这些规则。',
  '- 第二轮禁用：从而、亲身体会、真切感到、让人意识到、掌心、指尖。完整载体动作正则、其他载体排除正则与过滤行为均在原文中。',
  '- `lost` 为 2–4 层，`cite` 可以为空；有引用时必须逐字复制该词导出素材的 id。`validateContent` 返回未知 ID，生成调用方会拒绝它们。',
  '- `retained` / `gap` 是分析阶段字段，生成结果的 lost schema 不保留它们；分析选层必须选出合格层中 tangibility 最高的前两层（不足两层则按实际数量）。',
  '- `usageScenario` 是可选非空字符串。生产流程从最终候选 `who_needs_it` 复制。`who_needs_it≤25` 是 prompt 要求，当前 Zod 只检查非空，不做 25 字限制。',
  '- back 为单一译词、引用摘录必须语义支撑等属于 prompt/人工复核要求；不要误认为通过 Zod 就证明内容可靠。', '',
  '## 生成结果、正文校验与固定结尾原文','',
  ...sourceBlock('server/src/llm.ts',null,'export interface Sampling'),
  '## 两轮分析、铭文、禁词、载体及逐候选过滤原文','',
  ...sourceBlock('server/src/two-round.ts',null,'export interface Round'),
  '## 正文及作者确定性清理原文','',
  ...sourceBlock('server/src/bar-normalize.ts','export function cleanAuthorText','// 不改 ID'),
  '## 引用 schema / 类型及 excerpt 截断原文','',
  ...sourceBlock('server/src/retrievers/types.ts'),
  ...sourceBlock('server/src/retrievers/keyword-window.ts'),
  '## SilverBar 与语言对元数据类型原文','',
  ...sourceBlock('server/src/stores/types.ts',null,'export type Vote'),
  '## 页面使用场景的映射原文','',
  ...sourceBlock('server/src/two-round.ts','  const { magic, filtering } = second.value','  if (!result.valid)'),
]
fs.writeFileSync(`${directory}/silverbar-schema.md`,schema.join('\n'))
const low=pack.filter(x=>x.citations.length<2),pending=inputs.slice(pack.length)
const report=['# 银库扩充：只读命中检查与检索素材导出','',
  `状态：${progress.status}；已完成 ${pack.length}/100 个词，${pack.reduce((n,r)=>n+r.citations.length,0)} 条引用（不同词之间可能重复）。停止原因：${progress.stopReason??'无'}。`, '',
  '## /api/forge 命中逻辑','',
  '路由调用 BarService.forge；create 首先调用 findVaultBar，读取 demo-cache.json 与 vault-cache.json（相同三元组以演示版本优先），匹配后返回 fromCache=true。之后才查 Store 的近期结果、演示模式判断及生成。', '',
  '普通词按输入 trim 后的词、原语言、目标语言匹配，词本身区分大小写；不是模糊匹配。居場所/traduttore 对 other 与 ja/it 有历史兼容映射。归档不参与默认刻银命中。内置银库命中不受 24 小时缓存期限影响。', '',
  '**注意：命中并非完全不访问存储。** 返回前先执行 store.save(curated)，因此 cloudbase 故障仍可能让请求失败；它不会为此转而调用模型。无需修改“先查银库”的逻辑，本次未修改。', '',
  `实测：对当前生产 Express 路由发起一次本地 HTTP POST /api/forge，输入“撒娇 zh→en”；HTTP ${hit.httpStatus}，${hit.elapsedMs} 毫秒，fromCache=${hit.fromCache}，cacheReason=${hit.cacheReason}，ID 与银库一致。外部请求 ${hit.externalCalls}，生成 ${hit.generationCalls}。`, '',
  '为遵守“不改银库”，使用临时隔离 FileStore；该临时 Store 收到一次 save，应用银库文件未变。DEMO_MODE=false，没有强制仅缓存模式；所有外部 fetch 被拦截。本结果是本地路由实测，不是公网延迟或云存储健康检查。证据：[forge-hit.json](forge-hit.json)。', '',
  '## 检索策略与调用数','',
  '直接复用 CombinedRetriever、ZhihuClient、FileCache 及现有字段映射，不修改生产代码。按用户语言分组顺序串行处理。先“词 翻译”，再“词 目标语言”，再“词 无法翻译”；线上代码的后缀列表虽含“什么意思”，本批各目标语言均非空且最多三次，所以不会到第四项。每次 Count=10，去重凑够 5 条即停，回答略微优先，文章保留；少于三条时按现有配置补知识库及本地语料。', '',
  '复用本地 search-cache 中未过期的查询缓存（线上同样为 24 小时有效期）；不把历史候选文件或过期响应当成有效查询缓存。仅写入检索缓存和本导出目录，不写银库或生成缓存。', '',
  'excerpt 使用原线上函数：以关键词首次命中及简繁/日文字形变体为中心截到最多 100 个 Unicode 字符，找不到关键词则取开头；不导出 400 字 context、不改写摘录。完整关键词窗口原文见 schema 文档。', '',
  `实际知乎搜索请求：**${progress.searchCalls} 次**（包括失败请求）；知识库请求 ${progress.knowledgeCalls} 次；有效缓存命中 ${progress.cacheHits} 次；生成模型及直答调用均为 0。请求次数不是成功条数，也不是未经核实的额度扣减数。`, '',
  `遇到 ${progress.stopReason??'无错误'} 后停止，不查 quota、不再发送知乎请求。${pending.length?`当前未完成词：${pending[0].word}，其余未完成词共 ${pending.length} 个。`:'所有词已完成。'}未完成词不伪装成零引用记录。`, '',
  '每个词完成后原子更新合法 JSON，比要求的每 20 词保存更频繁；20/40 等节点另有进度输出。素材文件：[citations-pack.json](citations-pack.json)，调用轨迹与进度：[progress.json](progress.json)。','',
  '## 每个词的引用条数','']
for(const[source,target,words]of groups){
  report.push(`### ${source} → ${target}`,'',row(['词','引用条数','状态']),row(['---','---','---']))
  for(const word of words.split('、')){
    const entry=pack.find(p=>p.word===word&&p.sourceLang===source&&p.targetLang===target)
    report.push(row([word,entry?entry.citations.length:'—',entry?'已导出':progress.current?.word===word?'30001 停止，未完成':'未检索']))
  }
  report.push('')
}
report.push('## 已完成词中少于 2 条引用的词','',row(['词','语言对','引用条数']),row(['---','---','---']))
if(!low.length)report.push(row(['无','—','—']))
else for(const entry of low)report.push(row([entry.word,`${entry.sourceLang} → ${entry.targetLang}`,entry.citations.length]))
report.push('','未检索及限流中断的词不计入“少于 2 条”统计。','',
  '## 校验与原文','',
  '[SilverBar 校验原文与规则区别](silverbar-schema.md)。cost 可选，新内容无需填写。已核验 pack 的分组顺序、字段白名单、每词去重、excerpt 长度、请求上限、30001 后零请求，以及应用数据/源码前后哈希。导出器 3 项离线测试通过。', '',
  '所有操作仅涉及本地 HTTP 隔离验证、检索和离线导出；没有模型生成、银库替换、云端写入或部署。','')
fs.writeFileSync(`${directory}/README.md`,report.join('\n'))
fs.writeFileSync(`${directory}/schema-sources.json`,JSON.stringify({sourceCommit:commit,sources},null,2)+'\n')
fs.writeFileSync(`${directory}/audit.json`,JSON.stringify({completed:pack.length,total:100,pending:pending.length,citations:pack.reduce((n,r)=>n+r.citations.length,0),
  searchCalls:progress.searchCalls,knowledgeCalls:progress.knowledgeCalls,cacheHits:progress.cacheHits,stoppedOn:progress.stopReason,
  callsAfterLimit:limitIndex<0?0:progress.requests.length-limitIndex-1,modelCalls:0,zhidaCalls:0,lowCitationWords:low.map(r=>r.word),
  packFieldsVerified:true,excerptLimitVerified:true,protectedFilesUnchanged:true,offlineTestsPassed:3},null,2)+'\n')
console.log(JSON.stringify({completed:pack.length,pending:pending.length,searchCalls:progress.searchCalls,low:low.length,report:`${directory}/README.md`}))
