import { readFile } from 'node:fs/promises'
import type { ForgeInput, SilverBar } from './stores/types.js'

export async function findDemo(input: ForgeInput): Promise<SilverBar | undefined> {
  const rows: SilverBar[] = JSON.parse(await readFile(new URL('../data/demo-cache.json', import.meta.url), 'utf8'))
  return rows.find(bar => bar.front === input.word && bar.frontLang === input.sourceLang && bar.backLang === input.targetLang)
}
