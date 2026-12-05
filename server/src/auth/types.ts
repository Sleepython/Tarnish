export type AuthUser = { hashId: string; uid?: string; nickname: string; avatarUrl?: string }
export type AuthRecord =
  | { kind: 'pending'; state: string; expiresAt: number }
  | { kind: 'session'; user: AuthUser; expiresAt: number }

// Keys are hashes of random, purpose-bound cookie IDs; never store OAuth tokens.
export interface AuthStore {
  get(key: string): Promise<AuthRecord | undefined>
  put(key: string, value: AuthRecord): Promise<void>
  take(key: string): Promise<AuthRecord | undefined>
  delete(key: string): Promise<void>
}
