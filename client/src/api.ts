import type { ForgeInput, SilverBar, Vote } from './types'
import { listLocalBars, readLocalBar, saveLocalBar, voteLocal } from './lib/localVotes'

type Config = { store: 'file' | 'browser' | 'cloudbase'; loginEnabled: boolean }
async function request<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => { throw new Error('刻银服务未返回有效响应，请稍后重试。') })
  if (!res.ok) throw new Error(data.error || '请求失败')
  return data
}
export const getConfig = () => request<Config>('/config')
export async function forgeBar(input: ForgeInput) {
  const { store } = await getConfig()
  const bar = await request<SilverBar & { fromCache?: boolean }>('/forge', input)
  if (store !== 'browser') return bar
  const { fromCache, ...contents } = bar
  return { ...saveLocalBar(contents), fromCache }
}
export async function listBars() {
  return (await getConfig()).store === 'browser' ? listLocalBars() : request<SilverBar[]>('/bars')
}
export async function getBar(id: string) {
  return (await getConfig()).store === 'browser' ? readLocalBar(id) : request<SilverBar>('/bars/' + encodeURIComponent(id))
}
export async function voteBar(id: string, vote: Vote) {
  return (await getConfig()).store === 'browser' ? voteLocal(id, vote)
    : request<SilverBar>('/bars/' + encodeURIComponent(id) + '/vote', vote)
}
