import { configureRetrieval } from './retrievers/configured.js'
import { generate } from './generation.js'
import { ZhihuError } from './zhihu/client.js'
import { DemoCacheMiss, demoMode, findVaultBar } from './demo.js'
import { DailyLimitError } from './daily-limit.js'
import { DeviceLimitError } from './live-mode.js'
import { ForgeQueueTimeout } from './forge-queue.js'
import type { ForgeInput, ForgeStage, ForgeProgress, SilverBar, Store } from './stores/types.js'

export class GenerationError extends Error {}
type ForgeResponse = SilverBar & { fromCache?: boolean; cacheReason?: string }

export class BarService {
  readonly retrieval: ReturnType<typeof configureRetrieval>
  private pending = new Map<string, { promise: Promise<ForgeResponse>; listeners: Set<(stage: ForgeStage) => void>; stage?: ForgeStage; progress:ForgeProgress[]; progressListeners:Set<(event:ForgeProgress)=>void> }>()
  constructor(readonly store: Store) { this.retrieval = configureRetrieval(store) }

  async forge(input: ForgeInput, device?: string, onStage?: (stage: ForgeStage) => void,onProgress?:(event:ForgeProgress)=>void) {
    const key = JSON.stringify([input.word, input.sourceLang, input.targetLang])
    const existing = this.pending.get(key)
    if (existing) {
      if (onStage) { existing.listeners.add(onStage); if (existing.stage) onStage(existing.stage) }
      if(onProgress){existing.progressListeners.add(onProgress);existing.progress.forEach(onProgress)}
      try { return await existing.promise } finally { if (onStage) existing.listeners.delete(onStage);if(onProgress)existing.progressListeners.delete(onProgress) }
    }
    const entry = { promise: undefined as unknown as Promise<ForgeResponse>, listeners: new Set(onStage ? [onStage] : []), stage: undefined as ForgeStage | undefined,progress:[] as ForgeProgress[],progressListeners:new Set(onProgress?[onProgress]:[]) }
    const emit = (stage: ForgeStage) => { entry.stage = stage; for (const listener of entry.listeners) listener(stage) }
    const progress=(event:ForgeProgress)=>{entry.progress.push(event);for(const listener of entry.progressListeners)listener(event)}
    entry.promise = Promise.resolve().then(() => this.create(input, device, emit,progress)).finally(() => this.pending.delete(key))
    this.pending.set(key, entry)
    return entry.promise
  }
  private async create(input: ForgeInput, device?: string, onStage?: (stage: ForgeStage) => void,onProgress?:(event:ForgeProgress)=>void): Promise<ForgeResponse> {
    const curated = await findVaultBar(input)
    if (curated) return { ...await this.store.save(curated), fromCache: true, cacheReason: demoMode() ? 'demo' : 'saved' }
    const previous = await this.store.findLatest(input)
    if (previous && (demoMode() || Date.parse(previous.createdAt) > Date.now() - 86_400_000))
      return { ...previous, fromCache: true, cacheReason: demoMode() ? 'demo' : 'recent' }
    if (demoMode()) throw new DemoCacheMiss()
    let record
    try { record = await generate(input, this.store, this.retrieval, undefined, device, onStage,onProgress) }
    catch (error) {
      if(error instanceof ForgeQueueTimeout)throw error
      const reason = error instanceof ZhihuError && error.limited ? 'rate-limit'
        : error instanceof DailyLimitError ? 'daily-limit' : error instanceof DeviceLimitError ? 'rate-limit'
        : error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name) ? 'timeout' : 'upstream-error'
      if (previous) return { ...previous, fromCache: true, cacheReason: reason }
      if (error instanceof ZhihuError && error.limited) {
        throw new GenerationError('生成服务额度或频率受限，暂无可用缓存')
      }
      throw error
    }
    if (!record.result) {
      if (previous) return { ...previous, fromCache: true,
        cacheReason: record.limited ? 'rate-limit' : record.timedOut ? 'timeout' : 'upstream-error' }
      if (record.limited || record.timedOut) {
        throw new GenerationError(record.limited ? '生成服务额度或频率受限，暂无可用缓存' : '生成超时，暂无可用缓存')
      }
      throw new GenerationError('生成失败，未取得通过校验的银条')
    }
    const saved = await this.store.save(record.result)
    return record.fromCache ? { ...saved, fromCache: true } : saved
  }
}
