import type { ForgeInput, SilverBar, Vote } from './types'
import { listLocalBars, readLocalBar, saveLocalBar, voteLocal } from './lib/localVotes'
import { deviceId } from './lib/device'
import { readForgeStream } from './lib/forge-stream'
import type { ForgeStage, ForgeProgress } from '../../server/src/stores/types'
import type { AuthUser } from '../../server/src/auth/types'

type Config = { store: 'file' | 'browser' | 'cloudbase'; loginEnabled: boolean; liveMode: boolean; zhihuRetrievalEnabled: boolean; askEnabled: boolean }
async function request<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Silver-Device': deviceId() }, body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => { throw new Error('刻银服务未返回有效响应，请稍后重试。') })
  if (!res.ok) throw new Error(data.error || '请求失败')
  return data
}
export const getConfig = () => request<Config>('/config')
export const getMe = () => request<{ user: AuthUser | null; expiresAt?: number }>('/me')
export const logout = () => request<{ ok: boolean }>('/auth/logout', {})
export async function forgeBar(input: ForgeInput, onStage?: (stage: ForgeStage) => void,onProgress?:(event:ForgeProgress)=>void) {
  const { store } = await getConfig()
  const bar = onStage ? await readForgeStream(await fetch('/api/forge', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', 'X-Silver-Device': deviceId() }, body: JSON.stringify(input),
  }), onStage,onProgress) : await request<SilverBar & { fromCache?: boolean; cacheReason?: string }>('/forge', input)
  if (store !== 'browser') return bar
  const { fromCache, cacheReason, ...contents } = bar
  return { ...saveLocalBar(contents), fromCache, cacheReason }
}
export async function listBars() {
  if ((await getConfig()).store !== 'browser') return request<SilverBar[]>('/bars')
  const seeds = await request<SilverBar[]>('/bars')
  seeds.forEach(saveLocalBar)
  const local = listLocalBars()
  return local.filter(bar => !seeds.some(seed => seed.id !== bar.id && seed.front === bar.front
    && seed.frontLang === bar.frontLang && seed.backLang === bar.backLang))
}
export async function getBar(id: string) {
  if ((await getConfig()).store !== 'browser') return request<SilverBar>('/bars/' + encodeURIComponent(id))
  return readLocalBar(id) ?? saveLocalBar(await request<SilverBar>('/bars/' + encodeURIComponent(id)))
}
export async function voteBar(id: string, vote: Vote) {
  const config = await getConfig()
  return config.store === 'browser' ? voteLocal(id, vote, config.liveMode)
    : request<SilverBar>('/bars/' + encodeURIComponent(id) + '/vote', vote)
}
