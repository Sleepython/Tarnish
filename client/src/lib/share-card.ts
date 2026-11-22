import type { SilverBar, Citation } from '../types'

export const characters = (text: string) => Array.from(text)
export const dedicationText = (text: string) => characters(text.replace(/[\r\n\t]/g, ' ')).slice(0, 20).join('')
export function shorten(text: string, limit = 60) {
  const clean = text.trim()
  if (characters(clean).length <= limit) return clean
  const head = characters(clean).slice(0, limit).join('')
  const end = [...head.matchAll(/[。！？.!?；;]/g)].at(-1)?.index
  return (end === undefined ? head.trimEnd() : head.slice(0, end + 1)) + '……'
}
export function shareMeanings(bar: SilverBar) {
  const valid = (i: unknown): i is number => Number.isInteger(i) && Number(i) >= 0 && Number(i) < bar.lost.length
  const preferred = valid(bar.selected_lost) ? bar.selected_lost : valid(bar.chosen_lost) ? bar.chosen_lost : undefined
  const indexes = [...new Set([...(preferred === undefined ? [] : [preferred]), ...bar.lost.map((_, i) => i)])].slice(0, 2)
  return indexes.map(i => shorten(bar.lost[i].meaning))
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
  const row = rows[0], title = shorten(row.question, 28), author = shorten(row.author || '知乎用户', 12)
  return `依据 ${author === '知乎用户' ? '' : '@' + author}《${title}》等 ${rows.length} 条知乎讨论`
}
export const shareUrl = (id: string, origin: string) => new URL('/#/bars/' + encodeURIComponent(id), origin).href
export const shareFilename = (word: string) => '失译之银-' + (word.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 80) || '银条') + '.png'
export function saveMode(ua: string, canShareFiles: boolean, touchPoints = 0): 'wechat' | 'share' | 'download' {
  if (/MicroMessenger/i.test(ua)) return 'wechat'
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)
  return mobile && canShareFiles ? 'share' : 'download'
}
export const isSafari = (ua: string) => /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|Android|FxiOS/i.test(ua)
