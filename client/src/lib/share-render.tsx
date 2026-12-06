import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { SilverBar } from '../types'
import ShareCard from '../components/ShareCard'
import { isSafari, shareMeanings, shareSource, fitShareSource, shareExportDate } from './share-card'
import { isCracked } from './purity'
import fontUrl from '../assets/fonts/NotoSerifSC-500.woff2?url'
import { attributionParts } from './translation'

export type CardImage = { blob: Blob; dataUrl: string }
const cache = new Map<string, CardImage>()
const pending = new Map<string, Promise<CardImage>>()
let queue: Promise<unknown> = Promise.resolve()
let fonts: Promise<string> | undefined
const dataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(Error('图片读取失败'))
  reader.readAsDataURL(blob)
})
export function cardKey(bar: SilverBar, dedication: string, url: string, exportDate = shareExportDate()) {
  return JSON.stringify([bar.id, bar.front, bar.back, bar.frontLang, bar.backLang, shareMeanings(bar),
    bar.magic, shareSource(bar), bar.confidence, isCracked(bar), dedication, url, exportDate])
}
export const cachedCard = (key: string) => cache.get(key)
function fit(node: HTMLElement, bar: SilverBar) {
  const source = node.querySelector<HTMLElement>('.share-card-evidence')!
  // Measure the actual protected spans, including the CSS separation around names.
  const setSource = (text: string) => source.replaceChildren(...attributionParts(text, bar.citations.map(row => row.author)).map(part => {
    const span = document.createElement('span')
    span.textContent = part.text
    if (part.protected) { span.translate = false; span.className = 'notranslate' }
    return span
  }))
  setSource(fitShareSource(source.dataset.source!, text => {
    setSource(text)
    return source.scrollWidth <= source.clientWidth
  }))
  for (const term of node.querySelectorAll<HTMLElement>('[data-fit="term"]')) {
    let size = parseFloat(getComputedStyle(term).fontSize)
    const available = term.parentElement!.clientWidth - 64
    while (term.scrollWidth > available && size > 8) term.style.fontSize = --size + 'px'
    if (term.scrollWidth > available) throw Error('银条文字无法排入图片')
  }
  const footer = node.querySelector<HTMLElement>('.share-card-footer')!
  const magic = node.querySelector<HTMLElement>('[data-fit="magic"]')!
  let size = parseFloat(getComputedStyle(magic).fontSize)
  const bottom = () => node.getBoundingClientRect().bottom - parseFloat(getComputedStyle(node).paddingBottom)
  while (footer.getBoundingClientRect().bottom > bottom() && size > 34) magic.style.fontSize = --size + 'px'
  if (footer.getBoundingClientRect().bottom > bottom() + 1) {
    node.dataset.compact = 'true'
  }
  if (footer.getBoundingClientRect().bottom > bottom() + 1 || node.scrollHeight > 1440) throw Error('卡片内容过长')
}
async function render(bar: SilverBar, dedication: string, url: string, exportDate: string): Promise<CardImage> {
  const [image, qr] = await Promise.all([import('html-to-image'), import('qrcode')])
  await document.fonts.ready
  await document.fonts.load('500 46px "Noto Serif SC"', bar.front + bar.back + bar.magic)
  const qrUrl = await qr.toDataURL(url, { width: 158, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#ffffffff', light: '#00000000' } })
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  let node: HTMLDivElement | null = null
  try {
    flushSync(() => root.render(<ShareCard bar={bar} dedication={dedication} qr={qrUrl} exportDate={exportDate} cardRef={el => { node = el }} />))
    if (!node) throw Error('卡片未就绪')
    const card = node as HTMLDivElement
    await Promise.all([...card.querySelectorAll('img')].map(img => img.decode()))
    fit(card, bar)
    fonts ??= fetch(fontUrl).then(async response => {
      if (!response.ok) throw Error('字体加载失败')
      const embedded = await dataUrl(await response.blob())
      return `@font-face { font-family: 'Noto Serif SC'; font-style: normal; font-weight: 400 700; src: url('${embedded}') format('woff2'); }`
    }).catch(error => { fonts = undefined; throw error })
    const fontEmbedCSS = await fonts
    if (!fontEmbedCSS.includes('data:')) throw Error('字体嵌入失败')
    const options = { pixelRatio: 1, width: 1080, height: 1440, fontEmbedCSS }
    if (isSafari(navigator.userAgent)) await image.toBlob(card, options)
    const blob = await image.toBlob(card, options)
    if (!blob || blob.type !== 'image/png') throw Error('图片导出失败')
    return { blob, dataUrl: await dataUrl(blob) }
  } finally { root.unmount(); host.remove() }
}
export function renderCard(bar: SilverBar, dedication: string, url: string) {
  const exportDate = shareExportDate()
  const key = cardKey(bar, dedication, url, exportDate)
  const hit = cache.get(key)
  if (hit) return Promise.resolve(hit)
  if (pending.has(key)) return pending.get(key)!
  const task = queue.then(() => render(bar, dedication, url, exportDate)).then(image => {
    cache.set(key, image)
    while (cache.size > 8) cache.delete(cache.keys().next().value!)
    return image
  }).finally(() => pending.delete(key))
  pending.set(key, task)
  queue = task.catch(() => {})
  return task
}
