import type { SilverBar, Citation } from '../types'
import { isVisibleLayer, layerSources, magicLayerIndex, isDictionaryCitation } from './layer-sources'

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
  const preferred = magicLayerIndex(bar)
  if (preferred === undefined) return []
  // 无法在完整分句处收短时，依次尝试下一层；不截出半句话。
  for (let offset = 0; offset < bar.lost.length; offset++) {
    const layer = bar.lost[(preferred + offset) % bar.lost.length]
    if (!isVisibleLayer(layer)) continue
    const meaning = cardMeaning(layer.meaning)
    if (meaning) return [meaning]
  }
  return []
}
export function shareSources(bar: SilverBar) {
  const index = magicLayerIndex(bar)
  return index === undefined ? [] : layerSources(bar.lost[index], bar)
}
export function shareSource(bar: SilverBar) {
  const index = magicLayerIndex(bar)
  if (index === undefined) return '依据：暂无可展示的依据'
  const used = new Set(bar.lost[index].cite)
  const rows = [...new Map(bar.citations.filter(row => used.has(row.id) && !isDictionaryCitation(row)).map(row => [row.id, row])).values()]
  rows.sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0))
  const name = (row: Citation) => (row.author || '').trim().replace(/^@+/, '').trim()
  const named = rows.find(row => name(row) && name(row) !== '知乎用户')
  const author = named ? name(named) : ''
  const authors = new Set(rows.map(row => name(row) && name(row) !== '知乎用户' ? `author:${name(row)}` : `anonymous:${row.id}`))
  const attribution = author && authors.size === 1 ? '@' + author
    : `${author ? '@' + author + ' 等 ' : ''}${authors.size} 位答主`
  return '依据：' + shareSources(bar).map(source => source === 'zhihu'
    ? `知乎（${attribution}）`
    : source === 'dict' ? '词典' : '大模型').join(' · ')
}
export function fitShareSource(source: string, fits: (text: string) => boolean) {
  if (fits(source)) return source
  // 放不下时使用通用出处，不切开作者名。
  const shorter = source.replace(/知乎（@.* 等 (\d+) 位答主）/, '知乎（$1 位答主）')
    .replace(/知乎（@.*）(?= · |$)/, '知乎（1 位答主）')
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
