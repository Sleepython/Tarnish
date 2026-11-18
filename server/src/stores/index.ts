import { BrowserStore } from './browser.js'
import { FileStore } from './file.js'
import type { Store } from './types.js'

export function createStore(mode = process.env.STORE || 'file', root?: URL): Store {
  if (mode === 'file') return new FileStore(root)
  if (mode === 'browser') return new BrowserStore()
  throw new Error('当前支持 STORE=file 或 browser；CloudBase 存储将在部署里程碑接入')
}
