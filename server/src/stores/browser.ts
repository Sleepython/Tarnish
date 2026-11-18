import type { CacheEntry, CacheStore, SilverBar, Store } from './types.js'
import { BrowserVoteError } from './types.js'
import { normalizeBar } from '../bar-normalize.js'

export class MemoryCache implements CacheStore {
  private entries = new Map<string, CacheEntry>()
  async get(key: string) {
    const entry = this.entries.get(key)
    if (entry && entry.expiresAt > Date.now()) return entry
    this.entries.delete(key)
  }
  async put(key: string, entry: CacheEntry) {
    this.entries.set(key, entry)
  }
}

export class BrowserStore implements Store {
  readonly mode = 'browser'
  readonly searchCache = new MemoryCache()
  readonly forgeCache = new MemoryCache()
  async list() { return [] }
  async findLatest() { return undefined }
  async getBar() { return undefined }
  async save(bar: SilverBar) { return normalizeBar(bar) }
  async vote(): Promise<undefined> { throw new BrowserVoteError() }
}

