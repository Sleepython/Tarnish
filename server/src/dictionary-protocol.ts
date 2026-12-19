// Loaded only after DICTIONARY_EVIDENCE has passed the runtime readiness check.
import { z } from 'zod'
import { systemPrompt, buildMessages, type Message } from './experiments/legacy/prompt.js'
import { analysisSchema } from './two-round.js'
import { isDictionaryCitation, type RetrievedCitation, type Lang } from './retrievers/types.js'

export class Stage6FormatError extends Error {}
export type Segment = RetrievedCitation & { parentId: string; selectedBack: boolean }
export type Evidence = { zhihu: RetrievedCitation[]; idMap: Record<string,string>; segments: Segment[] }
export function splitCard(text: string): string[] {
  const result: string[] = [], stack: string[] = []
  const pairs: Record<string,string> = { '(':')', '（':'）', '“':'”', '「':'」', '"':'"' }
  let part = ''
  const flush = () => { if(part.trim())result.push(part.trim());part='' }
  for(let i=0;i<text.length;i++) {
    const c=text[i]
    if(stack.at(-1)===c)stack.pop()
    else if(pairs[c])stack.push(pairs[c])
    part+=c
    // Keep quoted/parenthesized definitions intact; a heading belongs to the next line.
    if(c==='\n'&&!/[：:]\s*$/u.test(part))flush()
    else if(!stack.length && (/[；;。]/u.test(c) || c==='.' && (i===text.length-1||/\s/.test(text[i+1]))))flush()
  }
  flush();return result
}
export function prepareEvidence(citations: RetrievedCitation[], cards: RetrievedCitation[], back?: string): Evidence {
  const zhihu=[...new Map(citations.filter(c=>!isDictionaryCitation(c)).map(c=>[c.id,c])).values()].slice(0,5)
  const idMap=Object.fromEntries(zhihu.map((c,i)=>['z'+(i+1),c.id]))
  const segments=cards.flatMap(card=>splitCard(card.context).map((text,i)=>({ ...card,
    id:`${card.id}.${i+1}`, parentId:card.id, context:text, excerpt:text,
    selectedBack:back!==undefined&&card.dictionaryRole==='target'&&card.question.startsWith(`译词「${back}」`),
  })))
  return {zhihu,idMap,segments}
}
const quoteRule='引用词典 id 时，必须在 dict_quotes 中逐字摘出支持该层的卡片原文；摘不出原文就不要引用。dict_quotes 是 id 到摘录的对象，所有以 d 开头的 cite 都须有对应摘录；去首尾空格后至少 6 个字符，必须是该卡片原文的连续子串。'
const currentDictionaryPrompt=systemPrompt.split('\n').filter(line=>!line.startsWith('answer ')&&!line.startsWith('chosen_lost 是')).join('\n')
  .replace(',"chosen_lost":[0],"answer":"纯分析正文"','')
export const stage6Prompt=currentDictionaryPrompt.replace(quoteRule,
  '知乎摘录用 z1–z5 编号，词典用 d1.1、d1.2 等段落编号。cite 只能引用输入中实际显示的编号；引用词典时直接写段落编号，不再输出 dict_quotes。')
  .replaceAll('"dict_quotes":{}','"back_check":{"segments":[],"note":"译词卡片未涉及"}') + `
每层另给 back_check：{"segments":["已选译词的段落编号"],"note":"一句话说明这些义项为什么没有覆盖本层"}。
retained 为部分保留或完全丢失、且输入给出了已选译词的卡片时，segments 必须提供；核对的段落只能来自已选译词，不能拿其他候选译词或原词的段落替代。确实没有相关段落时写 []，note 写“译词卡片未涉及”。无已选译词卡片时可以写 []，说明词典未命中；完全保留层也可说明覆盖关系。
gap 中关于译词“只有/没有某种意思”的断言，必须与译词卡片一致；卡片列出的义项，不能在 gap 中说成译词没有。`

export function stage6Messages(word:string, source:Lang, target:Lang, evidence:Evidence, back?:string, selection=false):Message[] {
  const base=buildMessages(word,source,target,evidence.zhihu,back)
  const user=JSON.parse(base[1].content)
  user.citations=user.citations.map((row:{id:string},i:number)=>({...row,id:'z'+(i+1)}))
  user['词典释义']=evidence.segments.map(c=>`[${c.id}] ${c.author}｜${c.question}｜${c.context.replace(/\r?\n/g,' ')}`)
  if(!selection)user.back_segments=evidence.segments.filter(s=>s.selectedBack).map(s=>s.id)
  return [{role:'system',content:selection
    ? '只选择译词，不分析丢失的意义，不设计魔法。back 只写一个词或短语：从贴近原意的目标语言译法中选最常用的一个，不用斜杠、顿号或括号列备选。知乎摘录和原词词典释义供参考。只返回 JSON：{"back":"译词"}。'
    : stage6Prompt+'\n本次 back 已经确定。front 必须与输入 word 逐字一致，back 必须与输入 fixed_back 逐字一致，不得改选或改写译词。'},
    {role:'user',content:JSON.stringify(user)}]
}
export const backCheckSchema=z.object({segments:z.array(z.string()),note:z.string().trim().min(1)})
export function parseJson(text:string) { return JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1')) }
export function validateStage6(text:string,word:string,back:string,evidence:Evidence) {
  let raw
  try{raw=parseJson(text)}catch{throw new Stage6FormatError('第一轮不是有效 JSON')}
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Stage6FormatError('第一轮缺少字段对象')
  const known=new Set(evidence.segments.map(s=>s.id)),target=new Set(evidence.segments.filter(s=>s.selectedBack).map(s=>s.id))
  const droppedDictCites:{layer:number;id:string;reason:string}[]=[],backChecks:{layer:number;segments:string[];note:string}[]=[],gapWarnings:{layer:number;gap:string;terms:string[]}[]=[]
  if(Array.isArray(raw.lost))raw.lost=raw.lost.map((value:any,index:number)=>{
    if(!value||typeof value!=='object')return value
    const {dict_quotes:_legacy,back_check:provided,...layer}=value
    const required=target.size>0&&['部分保留','完全丢失'].includes(layer.retained)
    if(required&&(provided?.segments===undefined||provided?.note===undefined))throw new Stage6FormatError(`lost.${index}.back_check 缺少 segments 或 note`)
    const check=provided===undefined?{segments:[],note:target.size?'未提供（完全保留层）':'译词卡片未命中'}:backCheckSchema.parse(provided)
    if(check.segments.some((id:string)=>!target.has(id)))throw Error(`lost.${index}.back_check 包含不是已选译词的段落`)
    if(required&&!check.segments.length&&check.note!=='译词卡片未涉及')throw Error(`lost.${index}.back_check 空数组的 note 必须为译词卡片未涉及`)
    backChecks.push({layer:index,...check})
    const terms:string[]=typeof layer.gap==='string'?[...new Set<string>((layer.gap as string).match(/只剩|只指|只有|只|仅|对译的是/gu)||[])]:[]
    if(terms.length&&!check.segments.length)gapWarnings.push({layer:index,gap:layer.gap,terms})
    if(Array.isArray(layer.cite))layer.cite=layer.cite.flatMap((id:unknown)=>{
      if(typeof id!=='string')return [id]
      if(id.startsWith('d')){
        if(known.has(id))return [id]
        if(!droppedDictCites.some(d=>d.layer===index&&d.id===id))droppedDictCites.push({layer:index,id,reason:'unknown-segment'})
        return []
      }
      if(!Object.hasOwn(evidence.idMap,id))throw Error(`未知知乎短编号：${id}`)
      return [evidence.idMap[id]]
    })
    return layer
  })
  if(raw.confidence===undefined)raw.confidence=Array.isArray(raw.lost)&&raw.lost.length&&raw.lost.every((l:any)=>Array.isArray(l?.cite)&&l.cite.length)?'mid':'low'

  const parsed=analysisSchema.safeParse(raw)
  if(!parsed.success){
    const missing=parsed.error.issues.filter(issue=>issue.path.length&&issue.path.reduce((value:any,key)=>value?.[key],raw)===undefined)
    if(missing.length)throw new Stage6FormatError('第一轮缺少必填字段：'+missing.map(i=>i.path.join('.')).join('、'))
    throw parsed.error
  }
  if(parsed.data.front!==word||parsed.data.back!==back)throw Error('front/back 与输入不一致')
  return {analysis:parsed.data,metadata:{droppedDictCites,backChecks,gapWarnings}}
}
