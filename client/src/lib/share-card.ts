import type { SilverBar, Citation } from '../types'

export const characters = (text: string) => Array.from(text)
export function shareExportDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const part = (type: string) => parts.find(item => item.type === type)!.value
  return `${part('year')}-${part('month')}-${part('day')}`
}
export const dedicationText = (text: string) => characters(text.replace(/[\r\n\t]/g, ' ')).slice(0, 20).join('')
function outsideQuotes(text: string[], punctuation: string) {
  const pairs: Record<string, string> = { '“': '”', '「': '」', '‘': '’', '"': '"' }
  const stack: string[] = [], positions: number[] = []
  text.forEach((char, index) => {
    if (char === stack.at(-1)) stack.pop()
    else if (pairs[char]) stack.push(pairs[char])
    else if (!stack.length && punctuation.includes(char)) positions.push(index)
  })
  return positions
}
export function cardMeaning(text: string): string | undefined {
  const clean = text.trim().replace(
    /^(?:翻译成|译成|译为)\s*(?:“[^”]*”|「[^」]*」|"[^"]*"|‘[^’]*’|[^，,]*?)\s*后\s*[，,]\s*(?:丢掉了|丢失了|失去了|少了)?\s*/, ''
  ).replace(/…+|\.{3,}/g, '')
  const chars = characters(clean)
  const end = outsideQuotes(chars, '：；。')[0] ?? chars.length
  let result = chars.slice(0, end)
  if (result.length > 48) {
    const comma = outsideQuotes(result, '，、').filter(index => index <= 48).at(-1)
    if (comma === undefined) return undefined
    result = result.slice(0, comma)
  }
  return result.join('').trim().replace(/[，、；：。！？,.!?;:]+$/u, '').trim() || undefined
}
export function shareMeanings(bar: SilverBar) {
  const valid = (i: unknown): i is number => Number.isInteger(i) && Number(i) >= 0 && Number(i) < bar.lost.length
  const preferred = valid(bar.selected_lost) ? bar.selected_lost : valid(bar.chosen_lost) ? bar.chosen_lost : 0
  // 无法在完整分句处收短时，依次尝试下一层；不截出半句话。
  for (let offset = 0; offset < bar.lost.length; offset++) {
    const meaning = cardMeaning(bar.lost[(preferred + offset) % bar.lost.length].meaning)
    if (meaning) return [meaning]
  }
  return []
}
function onZhihu(row: Citation) {
  if (row.source === 'local') return false
  try { const url = new URL(row.url); return /^https?:$/.test(url.protocol) && (url.hostname === 'zhihu.com' || url.hostname.endsWith('.zhihu.com')) }
  catch { return false }
}
export function shareSource(bar: SilverBar) {
  const used = new Set(bar.lost.flatMap(layer => layer.cite))
  const rows = [...new Map(bar.citations.filter(row => used.has(row.id) && onZhihu(row)).map(row => [row.id, row])).values()]
  rows.sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0))
  if (!rows.length) return '暂无知乎出处，欢迎补充'
  const name = (row: Citation) => (row.author || '').trim().replace(/^@+/, '').trim()
  const author = name(rows[0])
  const authors = new Set(rows.map(row => name(row) && name(row) !== '知乎用户' ? `author:${name(row)}` : `anonymous:${row.id}`))
  return `出自 ${authors.size} 位知乎答主的讨论${author && author !== '知乎用户' ? ' · @' + author + (authors.size > 1 ? ' 等' : '') : ''}`
}
export function fitShareSource(source: string, status: string, fits: (text: string) => boolean) {
  const withStatus = (text: string) => [text, status].filter(Boolean).join(' · ')
  const full = withStatus(source)
  if (fits(full)) return full
  // 目前只署名最高赞答主；放不下时整段移除，不切开名字或省略状态。
  const authorStart = source.indexOf(' · @')
  const shorter = withStatus(authorStart < 0 ? source : source.slice(0, authorStart))
  if (fits(shorter)) return shorter
  throw Error('出处行无法排入图片')
}
export const shareUrl = (id: string, origin: string) => new URL('/#/bars/' + encodeURIComponent(id), origin).href
export const shareFilename = (word: string) => '失译之银-' + (word.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 80) || '银条') + '.png'
export function saveMode(ua: string, canShareFiles: boolean, touchPoints = 0): 'wechat' | 'share' | 'download' {
  if (/MicroMessenger/i.test(ua)) return 'wechat'
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)
  return mobile && canShareFiles ? 'share' : 'download'
}
export const isSafari = (ua: string) => /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|Android|FxiOS/i.test(ua)
