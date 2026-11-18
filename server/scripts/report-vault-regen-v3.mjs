import fs from 'node:fs'
const read = path => JSON.parse(fs.readFileSync(path, 'utf8'))
const directory = 'verification/vault-regen-v3'
const {words} = read(`${directory}/run-config.json`)
const online = read(`${directory}/online-before.json`)
const summary = read(`${directory}/summary.json`)
const count = value => Array.from(value.replace(/\s/g, '')).length
const cell = value => String(value ?? '—').replaceAll('|', '\\|').replaceAll('\n', '<br>')
const rawRound = (record, stage) => {
  const content = record.rounds.filter(r => r.stage === stage).at(-1)?.content
  return content && JSON.parse(content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'))
}
// 人工语言与效果审阅，不将模型自报的 exclusive_to_front 当成事实证明。
const reviews = {
  '曙光': ['有明显重叠', 'dawn 也可指破晓、天亮及初光，不能因译词不拆成“曙”字就断言不含初光。该层不满足“译词或常见用法完全不具备”的硬性要求。', '镜子亮起有照明/观察用途，非单纯变出光的外观；但取材层不合格。'],
  '嫁娶': ['方向差异较清楚', 'marry 不直接编码“女出嫁、男迎娶”的方向，取这一方向感有可区分的来源。模型第三层把 marriage 当作 marry 的用法并不严谨，但该层未入选。', '魔法中的“谁该搬进谁家”加入了规范性判断：原词可描述传统方向，却不自动提供“应该”的判断依据，需你审阅。'],
  '撒娇': ['常见用法重叠风险高', 'act cute 也可以用于向特定人讨好、求关注的场合；“不预设”不等于“完全不能表达”。第一轮据此排除译词共有义并不可靠。', '效果是直接获得宠爱，不是装饰；但仍接近译词常见的讨好用途。'],
  '承认': ['不满足独有要求', 'acknowledge 可用于承认错误、失败等语境；是否不情愿取决于语境。“不必然含有”被错误地当成“完全不具备”。备选第二层的理由甚至承认译词可表示承认权威。', '说谎时喉咙疼有具体约束效果；但从“不情愿承认”跳到了“测谎”，与该层的直接关系不足。'],
  '回溯': ['逆水意象可区分', 'backtrack 表示沿路线退回，通常不在词本身编码逆水上行；选中的第一层以“溯”的水行意象取材，有较清楚的区别。第二个备选层关于历史回顾的排除过强，最终未选。', '船逆水前行有实际用途；双腿浸冷水是使用者承受的不适，含时长也仍属于实际代价，并非只限制魔法持续时间。'],
  '行至水穷处': ['释义依据需谨慎', 'the end of the water 不包含主动寻源，但把原句“穷”直接解释成“寻求源流”仍需谨慎：到水尽头与主动找水源并非同一动作。模型的理由说明了译词缺什么，尚不能证明原词必然有这一层。', '找源头有用，不是装饰；每找到一处便失去记忆是实际损失，不是使用次数限制。'],
  '时间': ['空间字形意象可区分，效果仍抽象', '若只取“间”字的空间缝隙意象，可以与 time 区分；若取时间间隔则 time 也能表达。该层 cite 为空，应按模型分析看待。', '“两件事之间可站立的间隙”试图把空隙用于站立，但对象与实际用法仍难理解，不宜仅凭格式判为实用。'],
  'ditto': ['来源可区分，效果仍有重叠风险', '“已说出”的词源动作可与“同上”的字面指代方式区分；但魔法最终只是复述刚说的话，与“同上”的重复/引用功能很接近。词源联想本身不能保证魔法避开共有功能。', '复述有实际动作，不是装饰；失去自己的声音是明确代价。'],
  '雾霭': ['共有义与装饰问题仍在', 'mist 并不排除贴地、含湿的薄雾。模型把某些搭配偏好当成译词绝对缺义；“霭”的字形、本义说明也未作独立考证，不应当成已核实词源。', '只让脚下浮起湿气，没有说明遮蔽、保湿等作用，仍主要是把雾的外观变出来；不满足本次魔法原则。'],
  '气': ['选中哲学义可区分，但译词与措辞需审阅', '选中的生命本源/动力义确实不是 air 的一般气体义；但本轮把 back 从旧版 qi 改成 air，收窄了原词语境。不能只为了制造丢失义而挑较差译词。', '枯木长叶有实际效果，咳血是身体代价；“手心呼出的气”语义不清，也接近掌心意象套路，虽未命中字面禁词，仍建议你审阅。'],
  'serendipity': ['仅保留失败输出，不作为通过候选', '原始输出选择了童话中主动辨识/发现珍宝的一层，与“机缘巧合”的偶然性有可区分之处；故事细节和引用是否足以支持“智慧辨宝”尚需复核。', '选定的“显出旧物用处”有实际用途；但同轮第 2 个未选中候选写了“掌心地图”，按整轮候选风格校验拒绝，未重试。'],
}
let md = `# 银库重跑 v3：A / B / C / D 对照\n\n本次不部署、不合并 ui-polish。四根演示银条、问答缓存均未修改。囫囵吞枣暂不处理。\n\n`
md += `A 为 ${online.fetchedAt} 只读取得的当前线上版本；B 为 vault-regen；C 为 vault-regen-v2；D 为本轮修正后的两轮流程。失败版本不当作可选 SilverBar。下列层号从 1 开始；JSON 索引从 0 开始。\n\n`
md += `DeepSeek **${summary.deepseekCalls} 次**（每根 2 次），首轮格式重试 **${summary.retryCalls} 次**；知乎搜索 **0**，直答 **0**。10 根通过结构校验，serendipity 失败；未进行额外重试、缓存写入或线上变更。结构校验不能证明词义、引用或魔法取材正确。\n\n`
md += `## 第一项：已选 C 版写入本地银库\n\n| 词 | 新 ID（沿用预分配） | 旧 ID（保留档案） |\n|---|---|---|\n`
for (const row of read('server/data/vault-archive.json')) md += `| ${row.bar.front} | ${row.replacedBy} | ${row.bar.id} |\n`
md += `\n旧版可按 ID 回读，列表只展示新版；旧问答键不迁移，线上仍是 A。依赖 C 的旧 cost“离开墙面即失效”按你的选版原样保留，新 cost 规则只约束本轮 D 和之后生成。第一项提交 df05908。\n\n## 本轮概览\n\n| 词 | D 结构校验 | 最终层 | magic / cost 字数 | 耗时 | 人工选层复核 |\n|---|---|---|---|---|---|\n`
for(const word of words) {
  const d=read(`${directory}/${word}.json`), a=d.analysis??rawRound(d,'analysis'), m=d.magic??rawRound(d,'magic')
  md += `| ${word} | ${d.zodPassed?'通过':'失败'} | ${m.selected_lost+1} | ${count(m.magic)} / ${count(m.cost)} | ${(d.elapsedMs/1000).toFixed(2)}s | ${reviews[word][0]} |\n`
}
for(const word of words) {
  const a=online.bars.find(bar=>bar.front===word), b=read(`verification/vault-regen/${word}.json`), c=read(`verification/vault-regen-v2/${word}.json`), d=read(`${directory}/${word}.json`)
  const analysis=d.analysis??rawRound(d,'analysis'), magic=d.magic??rawRound(d,'magic')
  md += `\n## ${word}\n\n| 版本 | back | magic | cost |\n|---|---|---|---|\n`
  for (const [label,bar] of [['A（当前线上）',a],['B',b.result],['C',c.result],['D'+(d.zodPassed?'':'（失败原文，不可选）'),d.result??{back:analysis.back,...magic}]]) {
    md += bar ? `| ${label} | ${cell(bar.back)} | ${cell(bar.magic)} | ${cell(bar.cost)} |\n` : `| ${label} | 未通过校验 | 无有效候选 | — |\n`
  }
  md += `\nD：chosen_lost = ${JSON.stringify(analysis.chosen_lost)}；最终 selected_lost = ${magic.selected_lost}（第 ${magic.selected_lost+1} 层）。\n\n`
  for(const index of analysis.chosen_lost) {
    const layer=analysis.lost[index]
    md+=`- 第 ${index+1} 层${index===magic.selected_lost?'（最终选中）':''}，tangibility = ${layer.tangibility}：${layer.meaning}\n  - **模型给出的排除理由**：${layer.absence_reason}\n`
  }
  md+=`\n**人工复核：${reviews[word][0]}。** ${reviews[word][1]}\n\n**作用与代价：** ${reviews[word][2]}\n\n`
  const banned=magic.candidates.flatMap((candidate,index)=>/从而|亲身体会|真切感到|让人意识到|掌心|指尖/.test(candidate.magic+' '+candidate.cost)?[index+1]:[])
  md+=`形式检查：最终 magic ${count(magic.magic)} 字、cost ${count(magic.cost)} 字（均不超过 30 / 20）；${banned.length?'第 '+banned.join('、')+' 个候选含禁用措辞':'所有候选无所列禁用措辞'}。cost 是否是实际付出，见上方语义复核。\n\n`
  md+=`实际调用 ${d.calls} 次；耗时 ${(d.elapsedMs/1000).toFixed(2)} 秒。${d.zodPassed?'Zod 通过，引用 ID 均来自该词历史输入。':'Zod 失败：`'+cell(d.error)+'`。不重试、不形成通过候选。'} [完整记录](vault-regen-v3/${word}.json)。\n`
}
md+=`\n## 实现与验证\n\n- 第一轮只在 JSON 解析失败、缺必填字段时重试一次；confidence 缺失按全部层有引用→mid，否则 low 推断。传输错误、语义校验失败不走格式重试。\n- 第一轮逐层说明独有性及排除理由（仅分析记录保留），程序检查合格层及 tangibility 排序；第二轮只接收选中层的 meaning/index 和词标签，每层恰好两个候选，记录最终 selected_lost。\n- 旧数据仍兼容 chosen_lost 单索引或缺失；新数据 chosen_lost 为最多两个索引的数组。answer 只保留分析，结尾由代码追加最终魔法。四个原作示例保持原文。\n- 全部 58 项离线测试通过，前后端 TypeScript / Vite 构建通过；新增覆盖格式重试、confidence 推断、无合格层停止、每层两候选、旧结构兼容、旧 ID 回读等边界。\n- 生成前后受保护文件逐一比对 SHA-256，全部一致：demo-cache、完成第一项后的 vault-cache / vault-archive、demo-ask-warm、demo-ask-repair。生成脚本禁止请求非 DeepSeek 地址，不调用 Store 或检索器。\n- D 只存于 verification，不写入演示缓存或银库；等待逐根选版。本次未部署、未推送、未合并美化分支。\n`
fs.writeFileSync('verification/vault-regen-v3.md',md)
console.log('verification/vault-regen-v3.md written')
