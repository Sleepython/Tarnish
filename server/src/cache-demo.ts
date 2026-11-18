import { readFile, writeFile, rename } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { generationSchema, validateContent } from './llm.js'
import { excerptSchema } from './retrievers/types.js'
import { forgeInput } from './generation.js'
import { readVaultSeeds } from './demo.js'
import { createStore } from './stores/index.js'
import type { ForgeInput } from './stores/types.js'

const lang = z.enum(['zh', 'en', 'yue', 'ja', 'it', 'other'])
export const savedBarSchema = generationSchema.extend({
  id: z.uuid(), provider: z.string().min(1).optional(), frontLang: lang, backLang: lang,
  citations: z.array(excerptSchema.extend({
    excerpt: z.string().min(1).refine(s => Array.from(s).length <= 100),
    source: z.enum(['zhihu_search', 'knowledge', 'local']), voteUpCount: z.number().optional(),
  })),
  endorse: z.number().int().nonnegative(), challenge: z.number().int().nonnegative(),
  notes: z.array(z.string()), createdAt: z.iso.datetime(),
})

export async function cacheDemo(input: ForgeInput, value: unknown, root = new URL('../data/', import.meta.url)) {
  const bar = savedBarSchema.parse(value)
  if (bar.front !== input.word || bar.frontLang !== input.sourceLang || bar.backLang !== input.targetLang)
    throw Error('文件中的词和语言对与命令不一致，未修改缓存')
  const checked = validateContent(JSON.stringify(bar), input.word, bar.citations)
  if (!checked.valid || checked.unknownIds.length) throw Error('银条正文或引用 ID 校验失败，未修改缓存')
  const same = (row: typeof bar) => row.front === bar.front && row.frontLang === bar.frontLang && row.backLang === bar.backLang
  const demoPath = new URL('demo-cache.json', root), vaultPath = new URL('vault-cache.json', root)
  const demos = JSON.parse(await readFile(demoPath, 'utf8')) as typeof bar[]
  const vault = JSON.parse(await readFile(vaultPath, 'utf8')) as typeof bar[]
  const replacement = [...demos.filter(row => !same(row)), bar]
  async function atomic(path: URL, data: unknown) {
    const temp = new URL(randomUUID() + '.tmp', root)
    await writeFile(temp, JSON.stringify(data, null, 2) + '\n')
    await rename(temp, path)
  }
  // 先写演示版本；读取端会按语言对去重，避免中途退出时出现两个版本。
  await atomic(demoPath, replacement)
  await atomic(vaultPath, vault.filter(row => !same(row)))
  return bar
}

async function main() {
  const [word, sourceLang, targetLang, flag, file, ...extra] = process.argv.slice(2)
  if (extra.length || (flag !== undefined && (flag !== '--from' || !file)))
    throw Error('用法：npm run demo:cache -- 词 源语言 目标语言 [--from 结果.json]')
  const input = forgeInput.parse({ word, sourceLang, targetLang })
  let value: unknown
  if (file) {
    const entry = JSON.parse(await readFile(resolve(file), 'utf8'))
    value = entry.result ?? entry.data?.result ?? entry
  } else {
    value = (await readVaultSeeds()).find(row => row.front === word && row.frontLang === sourceLang && row.backLang === targetLang)
      ?? await createStore().findLatest(input)
  }
  if (!value) throw Error('没有已保存的结果；本命令不会调用模型')
  const bar = await cacheDemo(input, value)
  console.log(JSON.stringify({ id: bar.id, word: bar.front, provider: bar.provider, modelCalls: 0, saved: 'server/data/demo-cache.json' }))
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(error => { console.error(error instanceof Error ? error.message : '缓存导入失败'); process.exitCode = 1 })
