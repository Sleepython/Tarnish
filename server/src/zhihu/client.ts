import { createHash } from 'node:crypto'
import type { CacheStore } from '../stores/types.js'

export class ZhihuError extends Error {
  constructor(message: string, readonly limited = false) { super(message) }
}

export class ZhihuClient {
  private pending = new Map<string, Promise<unknown>>()
  constructor(private secret: string, private store: CacheStore, private send = fetch) {}

  async chat(model: string, messages: { role: 'system' | 'user'; content: string }[]) {
    const res = await this.postOrGet('/v1/chat/completions', { model, messages, stream: false }, 30_000)
    return this.readResponse(res)
  }

  search(query: string) {
    const params = new URLSearchParams({ Query: query, Count: '10' })
    return this.request('/api/v1/content/zhihu_search?' + params)
  }
  knowledge(word: string, id: string) {
    return this.request('/api/v1/knowledge/search', { Query: word, KnowledgeBaseIDs: [id], Limit: 5 })
  }
  private async request(path: string, body?: object) {
    if (!this.secret) throw new ZhihuError('未配置知乎凭据')
    const key = createHash('sha256').update(JSON.stringify([this.secret, path, body])).digest('hex')
    const existing = this.pending.get(key)
    if (existing) return existing
    const task = this.load(key, path, body)
    this.pending.set(key, task)
    try { return await task } finally { this.pending.delete(key) }
  }
  private async load(key: string, path: string, body?: object): Promise<unknown> {
    const cached = await this.store.get(key)
    if (cached && cached.expiresAt > Date.now()) return cached.data
    const envelope = await this.readResponse(await this.postOrGet(path, body, 10_000))
    if (envelope?.Code !== 0 || envelope.Data == null) throw new ZhihuError('知乎检索响应格式异常')
    try {
      await this.store.put(key, { data: envelope.Data, expiresAt: Date.now() + 86_400_000 })
    } catch { console.warn('检索缓存写入失败') }
    return envelope.Data
  }
  private postOrGet(path: string, body: object | undefined, timeout: number) {
    if (!this.secret) throw new ZhihuError('未配置知乎凭据')
    return this.send('https://developer.zhihu.com' + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + this.secret,
        'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    })
  }
  private async readResponse(res: Response) {
    const envelope = await res.json().catch(error => {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw error
      return null
    })
    if (Number(envelope?.Code) === 30001 || Number(envelope?.error?.code) === 30001 || res.status === 429)
      throw new ZhihuError('知乎限流或额度用完，已停止本次全部知乎请求', true)
    if (!res.ok) throw new ZhihuError('知乎 HTTP ' + res.status)
    if (envelope?.Code != null && envelope.Code !== 0) {
      const code = Number.isInteger(envelope?.Code) ? envelope.Code : '响应格式异常'
      throw new ZhihuError('知乎接口失败（' + code + '）')
    }
    return envelope
  }
}
