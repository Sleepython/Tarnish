import type { SilverBar, Vote } from '../types'
import { normalizeBar } from '../../../server/src/bar-normalize'

const prefix = 'silver:bar:'
export function readLocalBar(id: string): SilverBar | undefined {
  const text = localStorage.getItem(prefix + id)
  return text === null ? undefined : normalizeBar(JSON.parse(text))
}
export function saveLocalBar(bar: SilverBar) {
  bar = normalizeBar(bar)
  const existing = readLocalBar(bar.id)
  if (existing) return existing
  localStorage.setItem(prefix + bar.id, JSON.stringify(bar))
  return bar
}
export function listLocalBars() {
  const bars: SilverBar[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key?.startsWith(prefix)) {
      const bar = readLocalBar(key.slice(prefix.length))
      if (bar) bars.push(bar)
    }
  }
  return bars.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
export function voteLocal(id: string, vote: Vote, once = false) {
  const bar = readLocalBar(id)
  if (!bar) throw new Error('本浏览器中没有这根银条')
  const key = 'silver:vote:' + id
  if (once && localStorage.getItem(key)) throw new Error('这台设备已经为这根银条投过票了。')
  bar[vote.type]++
  if (vote.type === 'challenge' && vote.note?.trim()) bar.notes.push(vote.note.trim())
  localStorage.setItem(prefix + id, JSON.stringify(bar))
  if (once) localStorage.setItem(key, vote.type)
  return bar
}
