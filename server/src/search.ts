import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'
import { configureRetrieval } from './retrievers/configured.js'
import { KnowledgeRetriever } from './retrievers/knowledge.js'
import { ZhihuError } from './zhihu/client.js'

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) })
async function main() {
  const args = process.argv.slice(2)
  const inspect = args[0] === '--inspect-kb'
  const word = args[inspect ? 1 : 0]?.trim()
  if (!word || Array.from(word).length > 20 || args.length !== (inspect ? 2 : 1))
    throw new Error('用法：npm run search -- [--inspect-kb] 词（1–20 字符）')
  const { client, kbId, retriever } = configureRetrieval()
  if (inspect && (!client || !kbId)) throw new Error('检查 RAG 需要配置知乎检索、凭据和知识库 ID')
  if (!client) console.error('使用本地语料')
  const citations = inspect && client && kbId
    ? await new KnowledgeRetriever(client, kbId).search(word)
    : await retriever.search(word)
  if (!citations.length) console.error('没有可核对出处的匹配引用')
  console.log(JSON.stringify(citations, null, 2))
}
main().catch(error => {
  console.error(error instanceof ZhihuError || error?.constructor === Error ? error.message : '检索执行失败，请检查配置与本地语料')
  process.exitCode = 1
})
