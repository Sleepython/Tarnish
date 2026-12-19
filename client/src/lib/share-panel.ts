import type { SilverBar } from '../types'
import { isVisibleLayer } from './layer-sources'

const chars = (text: string) => Array.from(text)
const length = (text: string) => chars(text).length
const clip = (text: string, max: number) => chars(text).slice(0, Math.max(0, max)).join('')
const prose = (text: string) => text.replace(/《巴别塔》|巴别塔/g, '').replace(/\s+/g, ' ').trim()

export function shareCaption(bar: SilverBar, url: string, destination: 'general' | 'moments'): string {
  // Keep the terms and the complete URL intact; only shorten descriptive prose.
  if (/巴别塔/.test(bar.front + bar.back)) throw new Error('这个词暂不支持自动配文，请复制链接分享。')
  const meaning = prose(bar.lost.filter(isVisibleLayer).slice(0,2).map(layer=>layer.meaning).join('；') || '尚待讨论的意义')
  if (destination === 'moments') {
    const format = (value: string) => `${bar.front} → ${bar.back}：翻译丢掉了${value}。扫图里的二维码，刻一根你自己的银条。`
    const available = 80 - length(format(''))
    if (available < 1) throw new Error('原词或译词太长，无法生成 80 字内的配文，请复制链接分享。')
    return format(clip(meaning, Math.min(30, available)))
  }
  const format = (value: string, magic: string) => `我在「失译之银」刻了一根银条：${bar.front} → ${bar.back}。\n翻译丢掉的是：${value}\n魔法：${magic}\n来刻一根你自己的：${url}`
  const available = 200 - length(format('', ''))
  if (available < 2) throw new Error('词语或链接太长，无法生成 200 字内的配文，请复制链接分享。')
  const magic = prose(bar.magic)
  const meaningBudget = Math.min(60, length(meaning), Math.max(1, available - Math.min(length(magic), Math.ceil(available / 2))))
  return format(clip(meaning, meaningBudget), clip(magic, available - meaningBudget))
}

export const isWechat = (ua: string) => /MicroMessenger/i.test(ua)

type ShareNavigator = Pick<Navigator, 'canShare' | 'share'>
export function canShareImage(file: File | undefined, nav: Partial<ShareNavigator> = navigator): boolean {
  try { return !!file && typeof nav.share === 'function' && nav.canShare?.({ files: [file] }) === true }
  catch { return false }
}

export async function nativeShare(data: ShareData, nav: Pick<Navigator, 'share'> = navigator): Promise<'shared' | 'cancelled' | 'failed'> {
  try { await nav.share(data); return 'shared' }
  catch (error) { return (error as { name?: string })?.name === 'AbortError' ? 'cancelled' : 'failed' }
}

export type CopyResult = 'clipboard' | 'legacy' | 'manual'
export async function copyText(text: string, nav: Pick<Navigator, 'clipboard'> = navigator, doc: Document = document): Promise<CopyResult> {
  try { await nav.clipboard.writeText(text); return 'clipboard' } catch { /* Fall through in the same click handler, without a timer. */ }
  let input: HTMLTextAreaElement | undefined
  const previous = doc.activeElement as HTMLElement | null
  try {
    input = doc.createElement('textarea')
    input.value = text
    input.readOnly = true
    input.tabIndex = -1
    input.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;font-size:16px;'
    // Body is inert while a modal is open. Select inside the topmost dialog instead.
    const dialogs = doc.querySelectorAll('dialog[open]')
    ;(dialogs[dialogs.length - 1] || doc.body).appendChild(input)
    input.focus({ preventScroll: true }); input.select(); input.setSelectionRange(0, text.length)
    if (doc.execCommand('copy')) return 'legacy'
  } catch { /* A selectable field is the final fallback. */ }
  finally { input?.remove(); previous?.focus?.({ preventScroll: true }) }
  return 'manual'
}
