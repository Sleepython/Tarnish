import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { CacheStore } from './stores/types.js'

export class DailyLimitError extends Error {
  constructor() { super('今日新银条生成已达上限，仍可查看缓存银条。') }
}

const locks = new WeakMap<CacheStore, Promise<void>>()

// 本地单进程内串行预留次数，file 缓存跨服务重启保留当天计数。
export async function reserveForge(cache: CacheStore, now = Date.now()) {
  const limit = z.coerce.number().int().min(0).parse(process.env.FORGE_DAILY_LIMIT ?? 100)
  const task = (locks.get(cache) ?? Promise.resolve()).then(async () => {
    const day = new Date(now + 8 * 3600_000).toISOString().slice(0, 10)
    const key = createHash('sha256').update('forge-daily:' + day).digest('hex')
    const entry = await cache.get(key)
    const used = z.number().int().nonnegative().parse(entry?.data ?? 0)
    if (used >= limit) throw new DailyLimitError()
    const expiresAt = Date.parse(day + 'T00:00:00+08:00') + 86400_000
    await cache.put(key, { data: used + 1, expiresAt })
  })
  locks.set(cache, task.catch(() => {}))
  return task
}
