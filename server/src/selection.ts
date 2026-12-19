import { z } from 'zod'
import type { Message } from './prompt.js'
import type { Lang, RetrievedCitation } from './retrievers/types.js'

// Dictionary mode only. Deliberately has no dependency on Zhihu retrieval.
export function selectionMessages(word: string, source: Lang, target: Lang, cards: RetrievedCitation[]): Message[] {
  const names = { zh:'中文', en:'英语', yue:'粤语', ja:'日语', it:'意大利语', other:'其他语言' }
  return [{ role:'system', content:'只选择译词，不分析丢失的意义，不设计魔法。back 只写一个词或短语：从贴近原意的目标语言译法中选最常用的一个，不用斜杠、顿号或括号列备选。原词词典释义供参考。只返回 JSON：{"back":"译词"}。' },
    { role:'user', content:JSON.stringify({ word, sourceLang:names[source], targetLang:names[target],
      '词典释义':cards.filter(c=>c.dictionaryRole==='source').map(c=>`[${c.id}] ${c.author}｜${c.question}｜${c.context.replace(/\r?\n/g,' ')}`) }) }]
}
export function validateSelectedBack(content: string) {
  const raw=JSON.parse(content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1'))
  return z.object({back:z.string().trim().min(1).max(30).refine(s=>!/[\/、()（）\r\n]/u.test(s))}).strict().parse(raw).back
}
