import type { SilverBar } from '../types'

export function purity(bar: SilverBar) {
  const score = 50 + 10 * bar.citations.length + 5 * bar.endorse - 8 * bar.challenge
  const clamped = Math.max(0, Math.min(100, score))
  return Math.max(0, clamped - (bar.confidence === 'low' ? 20 : 0))
}

export function isCracked(bar: SilverBar) {
  return bar.challenge >= 3 && bar.challenge > bar.endorse
}
