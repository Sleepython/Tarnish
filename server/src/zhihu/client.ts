import { createHash } from 'node:crypto'
import type { CacheStore } from '../stores/types.js'
import { sseFrames } from '../sse.js'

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

  async *streamChat(messages: { role: 'user'; content: string }[]) {
    const response = await this.postOrGet('/v1/chat/completions', { model: 'zhida-fast-1p5', messages, stream: true }, 90_000)
    if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) {
      await this.readResponse(response)
      throw new ZhihuError('知乎直答未返回流式回答')
    }
    if (!response.body) throw new ZhihuError('知乎直答返回空响应')
    let stopped = false, content = false
    for await (const frame of sseFrames(response.body)) {
      if (frame.data === '[DONE]') {
        if (!stopped || !content) throw new ZhihuError('知乎直答回答不完整，请稍后再试')
        return
      }
      let chunk
      try { chunk = JSON.parse(frame.data) } catch { throw new ZhihuError('知乎直答流式数据格式异常') }
      if (Number(chunk?.Code) === 30001 || Number(chunk?.error?.code) === 30001)
        throw new ZhihuError('知乎直答额度或频率受限，请稍后再试', true)
      const choice = chunk?.choices?.[0]
      if (frame.event === 'error' || chunk?.error || (chunk?.Code != null && Number(chunk.Code) !== 0) || choice?.finish_reason === 'error')
        throw new ZhihuError('知乎直答中途报错，回答未完成')
      if (choice?.finish_reason && choice.finish_reason !== 'stop') throw new ZhihuError('知乎直答回答被中断，未保存为完整回答')
      if (choice?.finish_reason === 'stop') stopped = true
      // 明确只读取 delta.content，绝不转发 reasoning_content。
      if (typeof choice?.delta?.content === 'string' && choice.delta.content) {
        content = true
        yield choice.delta.content
      }
    }
    throw new ZhihuError('知乎直答连接中断，回答未完成')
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
