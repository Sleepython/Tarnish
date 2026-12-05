import { mkdir, readFile, rename, writeFile, unlink, readdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import type { AuthRecord, AuthStore } from '../auth/types.js'

export class FileAuthStore implements AuthStore {
  private nextSweep = 0
  constructor(private directory: URL) {}
  private path(key: string) {
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid auth storage key')
    return new URL(key + '.json', this.directory)
  }
  private async read(path: URL) {
    try { return JSON.parse(await readFile(path, 'utf8')) as AuthRecord }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Auth storage unavailable') }
  }
  async get(key: string) {
    const record = await this.read(this.path(key))
    if (record && record.expiresAt <= Date.now()) { await this.delete(key); return }
    return record
  }
  async put(key: string, value: AuthRecord) {
    const destination = this.path(key)
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    if (Date.now() >= this.nextSweep) {
      this.nextSweep = Date.now() + 60_000
      const names = await readdir(this.directory)
      for (const name of names.filter(name => /^[a-f0-9]{64}\.json$/.test(name))) {
        const record = await this.read(new URL(name, this.directory))
        if (record && record.expiresAt <= Date.now()) await this.delete(name.slice(0, -5))
      }
    }
    const temp = new URL(randomUUID() + '.tmp', this.directory)
    try { await writeFile(temp, JSON.stringify(value), { mode: 0o600 }); await rename(temp, destination) }
    finally { await unlink(temp).catch(() => {}) }
  }
  async delete(key: string) {
    try { await unlink(this.path(key)) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Auth storage unavailable') }
  }
  async take(key: string) {
    // Atomic rename makes callback consumption single-use even across FileStore instances.
    const claimed = new URL(randomUUID() + '.claim', this.directory)
    try { await rename(this.path(key), claimed) }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw new Error('Auth storage unavailable') }
    try { const record = await this.read(claimed); return record && record.expiresAt > Date.now() ? record : undefined }
    finally { await unlink(claimed).catch(() => {}) }
  }
}
