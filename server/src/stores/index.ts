import { BrowserStore } from './browser.js'
import { FileStore } from './file.js'
import { CloudBaseStore } from './cloudbase.js'
import type { Store } from './types.js'

export function createStore(mode = process.env.STORE || 'file', root?: URL): Store {
  if (mode === 'file') return new FileStore(root)
  if (mode === 'browser') return new BrowserStore()
  if (mode === 'cloudbase') return new CloudBaseStore()
  throw new Error('STORE 必须为 file、browser 或 cloudbase')
}
