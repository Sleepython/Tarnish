// This module deliberately imports no dictionary or native module until enabled.
let warned = false
let memo: { directory: string; value: Promise<DictionaryRuntime | undefined> } | undefined
export type DictionaryRuntime = { version: string; run: typeof import('./dictionary-generation.js').dictionaryTwoRound }
export async function dictionaryMode(options: { enabled?: boolean; directory?: string;
  load?: () => Promise<DictionaryRuntime>; warn?: (message: string) => void } = {}) {
  if (!(options.enabled ?? process.env.DICTIONARY_EVIDENCE === 'true')) return undefined
  const directory = options.directory ?? process.env.DICT_DIR ?? ''
  const load = options.load ?? (async () => {
    if (!directory) throw Error('missing directory')
    const { resolve } = await import('node:path')
    const { readFile } = await import('node:fs/promises')
    const { default: SQLite } = await import('better-sqlite3')
    for (const name of ['kaikki-en','kaikki-zh','kaikki-ja','kaikki-it','cedict']) {
      const db = new SQLite(resolve(directory, name + '.sqlite'), { readonly:true, fileMustExist:true, timeout:100 })
      try {
        db.pragma('cache_size=-4096'); db.pragma('mmap_size=0'); db.pragma('query_only=ON')
        db.prepare('SELECT word,lang,senses,etymology,translations FROM entries LIMIT 1').get()
        if(name==='kaikki-en')db.prepare('SELECT lang,word,entry_id,sense FROM reverse_translations LIMIT 1').get()
        if(name==='cedict')db.prepare('SELECT token,entry_id FROM reverse_tokens LIMIT 1').get()
      } finally { db.close() }
    }
    const version = JSON.parse(await readFile(resolve(directory,'version.json'),'utf8')).version
    if(typeof version!=='string'||!version)throw Error('missing version')
    return { version, run:(await import('./dictionary-generation.js')).dictionaryTwoRound }
  })
  const checked = () => load().catch(() => {
    if(!warned){warned=true;(options.warn??console.warn)('词典不可用，已使用关闭词典的生成流程')}
    return undefined
  })
  if(options.load)return checked()
  if(!memo||memo.directory!==directory)memo={directory,value:checked()}
  return memo.value
}
