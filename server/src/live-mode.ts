import { createHash } from 'node:crypto'
import type { CacheStore } from './stores/types.js'

export const liveMode = () => process.env.LIVE_MODE === 'true'
export const digest = (value: string) => createHash('sha256').update(value).digest('hex')
export class DeviceError extends Error {
  constructor() { super('无法识别当前设备，请启用浏览器本地存储后重试。') }
}
export class DeviceLimitError extends Error {
  constructor(kind: 'forge' | 'ask' = 'forge') { super(kind === 'forge'
    ? '同一设备每分钟最多刻 6 根新银条，请稍后再试；缓存银条仍可查看。'
    : '同一设备每分钟最多追问 3 次，请稍后再试；已有回答仍可查看。') }
}
export function deviceId(header: string | undefined, required = false) {
  if (!liveMode() && !required) return undefined
  if (!header || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(header)) throw new DeviceError()
  return digest(header)
}

const locks = new WeakMap<CacheStore, Promise<void>>()
// 日计数与设备频率只在一个 Node 进程内串行；部署必须 min=max=1。
export async function reserveDevice(cache: CacheStore, device: string | undefined, now = Date.now(), kind: 'forge' | 'ask' = 'forge') {
  if (!liveMode() || !device) return
  const task = (locks.get(cache) ?? Promise.resolve()).then(async () => {
    const key = digest(kind + '-device:' + device)
    const entry = await cache.get(key)
    const timestamps = (Array.isArray(entry?.data) ? entry.data : []).filter((time: unknown): time is number =>
      typeof time === 'number' && time > now - 60_000)
    if (timestamps.length >= (kind === 'forge' ? 6 : 3)) throw new DeviceLimitError(kind)
    await cache.put(key, { data: [...timestamps, now], expiresAt: now + 60_000 })
  })
  locks.set(cache, task.catch(() => {}))
  return task
}
