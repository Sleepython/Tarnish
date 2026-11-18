import type { RetrievedCitation, Lang } from './retrievers/types.js'

export type Message = { role: 'user' | 'system'; content: string }
export const systemPrompt = `你是一位语言学家，也是一位“刻银师”。分析翻译中丢失的意义，把意义差异写成一种魔法。用中文解释。
front 原样复制输入词。back 只写一个词或短语：从贴近原意的目标语言译法中选最常用的一个，不用斜杠、顿号或括号列备选。
lost 写 2–3 层，每层都点名选定的 back，说明原词翻译成它之后具体丢失了什么，例如哪种语气、关系或文化联想。不要讨论其他译词的优缺点。cite 是字符串数组，只能逐字复制能支持该层意思的摘录 id（包括负号）。不要把仅标题相关的摘录当作证据。
只有摘录原文包含该信息时才能在 cite 中引用。来自模型自身知识（包括词源、典故）的内容 cite 留空数组 []；不得用相关标题代替原文。资料不足时 confidence 写 low，不要编造归因。
magic 写一两句具体的效果，cost 写一句相关的代价。answer 写 300–500 个非空白字符，先给结论，再解释差异；引用摘录时写“@答主名 提到……”。作者为“知乎用户”时用“《标题》一文提到……”，填入实际标题，不用 @。魔法效果只填 magic。建议正文约 350 字。
只返回一个 JSON 对象，结构为 {"front":"…","back":"…","lost":[{"meaning":"…","cite":["摘录id"]}],"magic":"…","cost":"…","answer":"…","confidence":"high或mid或low"}。`

export function buildMessages(word: string, source: Lang, target: Lang, citations: RetrievedCitation[]): Message[] {
  const names = { zh: '中文', en: '英语', yue: '粤语', other: '其他方言' }
  const material = JSON.stringify({
    word, sourceLang: names[source], targetLang: names[target],
    citations: citations.map(({ id, author, question, context }) => ({ id, author, title: question, excerpt: context })),
  })
  return [{ role: 'system', content: systemPrompt }, { role: 'user', content: [
    '请根据下列词、语言对和摘录生成一根银条，直接填写末尾 JSON 模板。',
    material,
    'back 只填最常用的一个目标语言译词或短语。lost 的 2–3 层分别写“翻译成这个译词后丢失了什么”。逐层核对摘录原文：只引用原文包含该信息的 id；来自自身知识的内容 cite 必须留 []。magic 和 cost 各写具体效果或代价。answer 写 300–500 个非空白字符，署名引用用“@答主名 提到……”，作者为“知乎用户”时写“《标题》一文提到……”，不用 @。魔法效果单独填 magic。',
    '输出格式（仅输出填写好的 JSON，confidence 选 high、mid 或 low）：',
    '{"front":"","back":"","lost":[{"meaning":"","cite":[]}],"magic":"","cost":"","answer":"","confidence":""}',
  ].join('\n') }]
}
