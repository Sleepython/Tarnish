import type { SilverBar } from '../types'
import { isCracked } from './purity'
import { languages } from '../components/LanguagePicker'

export const vaultLanguages = { zh: '中文', en: '英文', yue: '粤语', ja: '日语', it: '意大利语', other: '其他' } as const
export type VaultFilters = { q: string; lang: string; sort: 'latest' | 'endorse' | 'challenge'; cracked: boolean }
export const groupKey = (bar: Pick<SilverBar, 'front' | 'frontLang'>) => JSON.stringify([bar.front.trim().toLowerCase(), bar.frontLang])
const latest = (a: SilverBar, b: SilverBar) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)

export function groupBars(bars: SilverBar[]) {
  const groups = new Map<string, SilverBar[]>()
  for (const bar of bars) {
    const key = groupKey(bar)
    groups.set(key, [...(groups.get(key) ?? []), bar])
  }
  return [...groups].map(([key, members]) => ({ key, members: members.sort(latest) }))
}

export function readVaultFilters(query: string): VaultFilters {
  const p = new URLSearchParams(query)
  const sort = p.get('sort'), lang = p.get('lang') ?? ''
  return { q: p.get('q') ?? '', lang: Object.hasOwn(vaultLanguages, lang) ? lang : '',
    sort: sort === 'endorse' || sort === 'challenge' ? sort : 'latest', cracked: p.get('cracked') === '1' }
}
export function vaultHash(filters: VaultFilters) {
  const p = new URLSearchParams()
  if (filters.q) p.set('q', filters.q)
  if (filters.lang) p.set('lang', filters.lang)
  if (filters.sort !== 'latest') p.set('sort', filters.sort)
  if (filters.cracked) p.set('cracked', '1')
  return '#/vault' + (p.size ? '?' + p : '')
}
export const forgeHash = (word: string) => '#/?' + new URLSearchParams({ word })
export const hasMixedTargets = (members: SilverBar[]) => new Set(members.map(bar => bar.backLang)).size > 1
export const targetLabel = (bar: SilverBar, members: SilverBar[]) => hasMixedTargets(members) ? languages[bar.backLang] : ''

export function selectVault(bars: SilverBar[], filters: VaultFilters) {
  const q = filters.q.trim().toLowerCase()
  return groupBars(bars).flatMap(group => {
    const matching = group.members.filter(bar => (!filters.lang || bar.frontLang === filters.lang)
      && (!filters.cracked || isCracked(bar))
      && (!q || bar.front.toLowerCase().includes(q) || bar.back.toLowerCase().includes(q)))
    return matching.length ? [{ ...group, bar: matching[0] }] : []
  }).sort((a, b) => {
    // 不相加票数；按当前代表银条排序，默认代表是符合筛选条件的最新一根。
    const score = filters.sort === 'latest' ? 0 : b.bar[filters.sort] - a.bar[filters.sort]
    return score || latest(a.bar, b.bar)
  })
}
