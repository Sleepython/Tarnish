import cloudbase from '@cloudbase/node-sdk'
import type { AuthRecord, AuthStore } from '../auth/types.js'
import { digest } from '../live-mode.js'
import { normalizeBar, sourceAliases } from '../bar-normalize.js'
import { DuplicateVoteError, checkVoteNote, type CacheEntry, type CacheStore, type ForgeInput, type SilverBar, type Store, type Vote } from './types.js'

// SDK 普通 get 返回数组，事务内 doc.get 返回单个对象；不将数据库元数据返回前端。
function publicBar(row: SilverBar & { _id?: string; _openid?: string }): SilverBar {
  const { _id, _openid, ...bar } = row
  return normalizeBar(bar)
}
function connect() {
  const env = process.env.TCB_ENV_ID
  if (!env) throw new Error('STORE=cloudbase 需要配置 TCB_ENV_ID')
  const accessKey = process.env.CLOUDBASE_APIKEY
  const secretId = process.env.TCB_SECRET_ID, secretKey = process.env.TCB_SECRET_KEY
  if (!accessKey && !(secretId && secretKey)) throw new Error('CloudBase 需要专用服务端 CLOUDBASE_APIKEY 或 TCB_SECRET_ID/TCB_SECRET_KEY')
  return cloudbase.init({ env, ...(accessKey ? { accessKey } : { secretId, secretKey }) }).database({ throwOnCode: true })
}
// SDK database() 的官方类型为 any，边界保留在本模块，业务层仅调用 Store。
type Database = ReturnType<typeof connect>
async function getDocument(doc: Database) {
  try { return (await doc.get()).data }
  catch (error) {
    // pgdoc 实测：不存在的 doc 返回 DOCUMENT_NOT_FOUND；旧文档库返回空 data。
    if ((error as { code?: string }).code === 'DOCUMENT_NOT_FOUND') return null
    throw error
  }
}
class CloudBaseCache implements CacheStore {
  constructor(private db: Database, private namespace: string) {}
  private doc(key: string) {
    if (!/^[a-f\d]{64}$/.test(key)) throw new Error('无效的缓存键')
    return this.db.collection('cache').doc(digest(this.namespace + ':' + key))
  }
  async get(key: string): Promise<CacheEntry | undefined> {
    const data = await getDocument(this.doc(key))
    const entry = data?.[0] as CacheEntry | undefined
    if (entry && entry.expiresAt > Date.now()) return { data: entry.data, expiresAt: entry.expiresAt }
  }
  async put(key: string, entry: CacheEntry) {
    // 生成记录可能含 undefined，先规范为实际 JSON，避免数据库 SDK 拒绝。
    await this.doc(key).set(JSON.parse(JSON.stringify(entry)))
  }
}

class CloudBaseAuthStore implements AuthStore {
  constructor(private db: Database) {}
  private doc(key: string, db = this.db) {
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid auth storage key')
    return db.collection('sessions').doc(key)
  }
  async get(key: string): Promise<AuthRecord | undefined> {
    const data = await getDocument(this.doc(key))
    const value = data?.[0]?.record as AuthRecord | undefined
    if (value && value.expiresAt <= Date.now()) { await this.delete(key); return }
    return value
  }
  async put(key: string, record: AuthRecord) { await this.doc(key).set({ record }) }
  async delete(key: string) { await this.doc(key).remove() }
  async take(key: string): Promise<AuthRecord | undefined> {
    return this.db.runTransaction(async (transaction: Database) => {
      const doc = this.doc(key, transaction)
      const data = await getDocument(doc)
      if (!data) return undefined
      await doc.remove()
      const value = data.record as AuthRecord
      return value && value.expiresAt > Date.now() ? value : undefined
    })
  }
}

export class CloudBaseStore implements Store {
  readonly auth: AuthStore
  readonly mode = 'cloudbase'
  readonly searchCache: CacheStore
  readonly forgeCache: CacheStore
  constructor(private db: Database = connect()) {
    this.auth = new CloudBaseAuthStore(db)
    this.searchCache = new CloudBaseCache(db, 'search')
    this.forgeCache = new CloudBaseCache(db, 'forge')
  }
  async list(): Promise<SilverBar[]> {
    const rows: SilverBar[] = []
    for (let offset = 0; ; offset += 100) {
      const { data } = await this.db.collection('bars').orderBy('createdAt', 'desc').orderBy('_id', 'asc').skip(offset).limit(100).get()
      rows.push(...data.map(publicBar))
      if (data.length < 100) return rows
    }
  }
  async getBar(id: string): Promise<SilverBar | undefined> {
    if (!/^[\da-f-]{36}$/i.test(id)) return undefined
    const data = await getDocument(this.db.collection('bars').doc(id))
    return data?.[0] && publicBar(data[0])
  }
  async findLatest(input: ForgeInput): Promise<SilverBar | undefined> {
    const results = await Promise.all(sourceAliases(input).map(async lang => {
      const { data } = await this.db.collection('bars').where({ front: input.word, frontLang: lang, backLang: input.targetLang })
        .orderBy('createdAt', 'desc').limit(1).get()
      return data[0] && publicBar(data[0])
    }))
    return results.filter((bar): bar is SilverBar => !!bar).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  }
  async save(bar: SilverBar): Promise<SilverBar> {
    return this.db.runTransaction(async (transaction: Database) => {
      const doc = transaction.collection('bars').doc(bar.id)
      const data = await getDocument(doc)
      if (data) return publicBar(data)
      await doc.create(JSON.parse(JSON.stringify(normalizeBar(bar))))
      return normalizeBar(bar)
    }).catch(async (error: unknown) => {
      // 同时首次保存同一演示银条时，唯一 ID 插入只能成功一次。
      const existing = await this.getBar(bar.id)
      if (existing) return existing
      throw error
    })
  }
  async vote(id: string, vote: Vote, device?: string): Promise<SilverBar | undefined> {
    if (!/^[\da-f-]{36}$/i.test(id)) return undefined
    return this.db.runTransaction(async (transaction: Database) => {
      const doc = transaction.collection('bars').doc(id)
      const data = await getDocument(doc)
      if (!data) return undefined
      const bar = publicBar(data)
      checkVoteNote(bar, vote)
      if (device) {
        const ballot = transaction.collection('votes').doc(digest(id + ':' + device))
        if (await getDocument(ballot)) throw new DuplicateVoteError()
        // pgdoc 对缺失文档的并发读取不形成写冲突；必须用唯一 ID create，不能 set/upsert。
        await ballot.create({ barId: id, device, type: vote.type, createdAt: new Date().toISOString() })
      }
      const patch: Record<string, unknown> = { [vote.type]: this.db.command.inc(1) }
      bar[vote.type]++
      if (vote.type === 'challenge' && vote.note) {
        bar.notes.push(vote.note)
        patch.notes = this.db.command.push([vote.note])
      }
      await doc.update(patch)
      return bar
    }).catch(async (error: unknown) => {
      if (device && await getDocument(this.db.collection('votes').doc(digest(id + ':' + device)))) throw new DuplicateVoteError()
      throw error
    })
  }
}
