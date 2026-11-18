import { ZhihuClient } from '../zhihu/client.js'
import { createStore } from '../stores/index.js'
import { CombinedRetriever } from './index.js'

export function configureRetrieval(store = createStore()) {
  const mode = process.env.RETRIEVER || 'zhihu'
  if (!['zhihu', 'local'].includes(mode)) throw new Error('无效的 RETRIEVER')
  const secret = process.env.ZHIHU_ACCESS_SECRET?.trim()
  const client = mode === 'zhihu' && secret
    ? new ZhihuClient(secret, store.searchCache) : undefined
  const kbId = process.env.ZHIHU_KB_ID?.trim()
  return { client, kbId, retriever: new CombinedRetriever(client, kbId) }
}
