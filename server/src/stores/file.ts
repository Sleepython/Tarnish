import { mkdir, readFile, rename, writeFile, readdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import type { CacheEntry, CacheStore, ForgeInput, SilverBar, Store, Vote } from './types.js'
import { DuplicateVoteError, checkVoteNote } from './types.js'
import { normalizeBar, matchesInput } from '../bar-normalize.js'
import { FileAuthStore } from './auth-file.js'

type StoredBar = SilverBar & { _voters?: string[] }
function publicBar({ _voters, ...bar }: StoredBar): SilverBar { return normalizeBar(bar) }

export class FileCache implements CacheStore {
  constructor(private directory = new URL('../../data/search-cache/', import.meta.url)) {}
  private path(key: string) {
    if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('无效的缓存键')
    return new URL(key + '.json', this.directory)
  }
  async get(key: string) {
    try {
      const entry: CacheEntry = JSON.parse(await readFile(this.path(key), 'utf8'))
      if (entry?.expiresAt > Date.now()) return entry
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('检索缓存读取失败')
    }
  }
  async put(key: string, entry: CacheEntry) {
    await mkdir(this.directory, { recursive: true })
    const temp = new URL(randomUUID() + '.tmp', this.directory)
    await writeFile(temp, JSON.stringify(entry), { mode: 0o600 })
    await rename(temp, this.path(key))
  }
}

export class FileStore implements Store {
  readonly auth: FileAuthStore
  readonly mode = 'file'
  readonly searchCache: FileCache
  readonly forgeCache: FileCache
  private directory: URL
  private writes: Promise<unknown> = Promise.resolve()

  constructor(root = new URL('../../data/', import.meta.url)) {
    this.auth = new FileAuthStore(new URL('auth/', root))
    this.directory = new URL('bars/', root)
    this.searchCache = new FileCache(new URL('search-cache/', root))
    this.forgeCache = new FileCache(new URL('forge-cache/', root))
  }
  async getBar(id: string): Promise<SilverBar | undefined> {
    const bar = await this.read(id)
    return bar && publicBar(bar)
  }
  private async read(id: string): Promise<StoredBar | undefined> {
    if (!/^[\da-f-]{36}$/i.test(id)) return undefined
    try { return JSON.parse(await readFile(new URL(id + '.json', this.directory), 'utf8')) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }
  async list() {
    let names: string[]
    try { names = await readdir(this.directory) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    const bars = await Promise.all(names.filter(n => n.endsWith('.json')).map(n => this.getBar(n.slice(0, -5))))
    return bars.filter((b): b is SilverBar => !!b).sort((a,b) => b.createdAt.localeCompare(a.createdAt))
  }
  async findLatest(input: ForgeInput) {
    return (await this.list()).find(b => matchesInput(b, input))
  }
  private serialize<T>(edit: () => Promise<T>) {
    const next = this.writes.then(edit)
    this.writes = next.catch(() => {})
    return next
  }
  private async write(bar: StoredBar) {
    if (!/^[\da-f-]{36}$/i.test(bar.id)) throw new Error('无效的银条 ID')
    await mkdir(this.directory, { recursive: true })
    const tmp = new URL(randomUUID() + '.tmp', this.directory)
    await writeFile(tmp, JSON.stringify(bar), { mode: 0o600 })
    await rename(tmp, new URL(bar.id + '.json', this.directory))
    return publicBar(bar)
  }
  save(bar: SilverBar) {
    return this.serialize(async () => await this.getBar(bar.id) ?? this.write(bar))
  }
  vote(id: string, vote: Vote, device?: string) {
    return this.serialize(async () => {
      const bar = await this.read(id)
      if (!bar) return undefined
      if (device && bar._voters?.includes(device)) throw new DuplicateVoteError()
      checkVoteNote(bar, vote)
      if (device) bar._voters = [...(bar._voters ?? []), device]
      bar[vote.type]++
      if (vote.type === 'challenge' && vote.note) bar.notes.push(vote.note)
      return this.write(bar)
    })
  }
}
