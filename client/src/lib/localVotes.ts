import type { SilverBar, Vote } from '../types'

const prefix = 'silver:bar:'
export function readLocalBar(id: string): SilverBar | undefined {
  const text = localStorage.getItem(prefix + id)
  return text === null ? undefined : JSON.parse(text)
}
export function saveLocalBar(bar: SilverBar) {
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
export function voteLocal(id: string, vote: Vote) {
  const bar = readLocalBar(id)
  if (!bar) throw new Error('本浏览器中没有这根银条')
  bar[vote.type]++
  if (vote.type === 'challenge' && vote.note?.trim()) bar.notes.push(vote.note.trim())
  localStorage.setItem(prefix + id, JSON.stringify(bar))
  return bar
}
