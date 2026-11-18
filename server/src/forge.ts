import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { configureRetrieval } from './retrievers/configured.js'
import { createStore } from './stores/index.js'
import { forgeInput, generate } from './generation.js'

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) })
async function main() {
  const [word, sourceLang, targetLang, flag, trial, ...rest] = process.argv.slice(2)
  if (rest.length || (flag !== undefined && !(flag === '--trial' && trial && /^[1-9]\d?$/.test(trial))))
    throw new Error('用法：npm run forge -- 词 源语言 目标语言 [--trial 编号]')
  const store = createStore()
  const record = await generate(forgeInput.parse({ word, sourceLang, targetLang }), store, configureRetrieval(store), trial)
  console.log(JSON.stringify(record, null, 2))
  if (!record.result) process.exitCode = 1
}
main().catch(error => {
  console.error(error instanceof z.ZodError ? '输入或配置不符合规格' : error instanceof Error ? error.message : '刻银失败')
  process.exitCode = 1
})
