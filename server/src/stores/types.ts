import type { z } from 'zod'
import type { generationSchema } from '../llm.js'
import type { Citation, Lang } from '../retrievers/types.js'
import type { AuthStore } from '../auth/types.js'

export interface CacheEntry {
  expiresAt: number
  data: unknown
}

// 检索阶段只需要 Store 的缓存读写能力。
export interface CacheStore {
  get(key: string): Promise<CacheEntry | undefined>
  put(key: string, entry: CacheEntry): Promise<void>
}
export type ForgeInput = { word: string; sourceLang: Lang; targetLang: Lang }
export type ForgeStage = 'search' | 'select-back' | 'analysis' | 'magic'
export type ForgeProgress =
  | { type:'queued'; stage:'search'; ahead:number; dictionary:boolean }
  | { type:'start'; stage:ForgeStage; dictionary?:boolean }
  | { type:'complete'; stage:'search'; count:number }
  | { type:'complete'; stage:'select-back'; back:string }
  | { type:'complete'; stage:'analysis'; back:string; lost:{meaning:string}[] }
  | { type:'complete'; stage:'magic'; magic:string; usageScenario?:string }
  | { type:'fallback'; stage:ForgeStage }
export type SilverBar = z.infer<typeof generationSchema> & {
  // cost 由 schema 推导为可选，仅兼容旧记录；新生成及前端不使用。
  provider?: string // 实际模型名；历史记录允许缺省。
  backNotInDict?: boolean // 内部追踪标记，不参与成色或重生成。
  id: string; frontLang: Lang; backLang: Lang; citations: Citation[]
  endorse: number; challenge: number; notes: string[]; createdAt: string
}
export type Vote = { type: 'endorse' | 'challenge'; note?: string }
export const VOTE_NOTE_MAX_LENGTH = 500
export const VOTE_NOTE_MAX_COUNT = 200
export class VoteNoteLimitError extends Error {
  constructor() { super('说明最多 500 字，每根银条最多保存 200 条说明；说明已满时仍可不填说明投票。') }
}
export function checkVoteNote(bar: SilverBar, vote: Vote) {
  if (vote.type === 'challenge' && vote.note &&
    (vote.note.length > VOTE_NOTE_MAX_LENGTH || bar.notes.length >= VOTE_NOTE_MAX_COUNT)) throw new VoteNoteLimitError()
}
export class DuplicateVoteError extends Error {
  constructor() { super('你已经为这根银条投过票了。') }
}
export class BrowserVoteError extends Error {
  constructor() { super('browser 模式的投票由浏览器本地保存') }
}
export interface Store {
  readonly auth?: AuthStore // browser-only storage cannot provide server account voting.
  readonly mode: 'file' | 'browser' | 'cloudbase'
  readonly searchCache: CacheStore
  readonly forgeCache: CacheStore
  list(): Promise<SilverBar[]>
  findLatest(input: ForgeInput): Promise<SilverBar | undefined>
  getBar(id: string): Promise<SilverBar | undefined>
  save(bar: SilverBar): Promise<SilverBar>
  vote(id: string, vote: Vote, device?: string): Promise<SilverBar | undefined>
}
