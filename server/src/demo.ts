import { readFile } from 'node:fs/promises'
import type { ForgeInput, SilverBar } from './stores/types.js'
import { matchesInput, normalizeBar } from './bar-normalize.js'

export const demoMode = () => process.env.DEMO_MODE === 'true'
export class DemoCacheMiss extends Error {
  constructor() { super('演示模式下没有这个词和语言对的缓存，请选择已准备的银条或前往银库。') }
}

export async function findDemo(input: ForgeInput): Promise<SilverBar | undefined> {
  const rows: SilverBar[] = JSON.parse(await readFile(new URL('../data/demo-cache.json', import.meta.url), 'utf8'))
  return rows.map(normalizeBar).find(bar => matchesInput(bar, input))
}

export async function readVaultSeeds(): Promise<SilverBar[]> {
  const files = ['demo-cache.json', 'vault-cache.json']
  const rows = await Promise.all(files.map(async file =>
    JSON.parse(await readFile(new URL('../data/' + file, import.meta.url), 'utf8')) as SilverBar[]))
  const unique = new Map<string, SilverBar>()
  for (const bar of rows.flat().map(normalizeBar)) {
    const key = JSON.stringify([bar.front, bar.frontLang, bar.backLang])
    if (!unique.has(key)) unique.set(key, bar)
  }
  return [...unique.values()]
}

export async function findVaultBar(input: ForgeInput): Promise<SilverBar | undefined> {
  return (await readVaultSeeds()).find(bar => matchesInput(bar, input))
}

// 档案只供旧 ID 回读，不参与列表、默认刻银命中或问答缓存迁移。
export async function findArchivedBar(id: string): Promise<SilverBar | undefined> {
  const rows: { bar: SilverBar; replacedBy: string; archivedAt: string }[] = JSON.parse(
    await readFile(new URL('../data/vault-archive.json', import.meta.url), 'utf8'))
  const row = rows.find(row => row.bar.id === id)
  return row && normalizeBar(row.bar)
}
