import { configureRetrieval } from './retrievers/configured.js'
import { generate } from './generation.js'
import { ZhihuError } from './zhihu/client.js'
import { findVaultBar } from './demo.js'
import type { ForgeInput, SilverBar, Store } from './stores/types.js'

export class GenerationError extends Error {}
type ForgeResponse = SilverBar & { fromCache?: boolean }

export class BarService {
  readonly retrieval: ReturnType<typeof configureRetrieval>
  private pending = new Map<string, Promise<ForgeResponse>>()
  constructor(readonly store: Store) { this.retrieval = configureRetrieval(store) }

  async forge(input: ForgeInput) {
    const key = JSON.stringify([input.word, input.sourceLang, input.targetLang])
    const existing = this.pending.get(key)
    if (existing) return existing
    const pending = this.create(input)
    this.pending.set(key, pending)
    try { return await pending } finally { this.pending.delete(key) }
  }
  private async create(input: ForgeInput): Promise<ForgeResponse> {
    const curated = await findVaultBar(input)
    if (curated) return { ...await this.store.save(curated), fromCache: true }
    const previous = await this.store.findLatest(input)
    if (previous && Date.parse(previous.createdAt) > Date.now() - 86_400_000)
      return { ...previous, fromCache: true }
    let record
    try { record = await generate(input, this.store, this.retrieval) }
    catch (error) {
      if (error instanceof ZhihuError && error.limited) {
        if (previous) return { ...previous, fromCache: true }
        throw new GenerationError('知乎额度或频率受限，暂无可用缓存')
      }
      throw error
    }
    if (!record.result) {
      if (record.limited || record.timedOut) {
        if (previous) return { ...previous, fromCache: true }
        throw new GenerationError(record.limited ? '知乎额度或频率受限，暂无可用缓存' : '生成超时，暂无可用缓存')
      }
      throw new GenerationError('生成失败，未取得通过校验的银条')
    }
    const saved = await this.store.save(record.result)
    return record.fromCache ? { ...saved, fromCache: true } : saved
  }
}
