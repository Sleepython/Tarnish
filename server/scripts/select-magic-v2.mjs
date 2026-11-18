// 用户已选：缘分 B、捱 A、居場所 A。只改本地演示文件，不生成内容。
import { readFile, writeFile } from 'node:fs/promises'
import { normalizeBar } from '../src/bar-normalize.ts'
const root = new URL('../../', import.meta.url)
const candidate = JSON.parse(await readFile(new URL('verification/magic-v2/缘分.json', root), 'utf8'))
if (candidate.front !== '缘分' || candidate.provider !== 'deepseek-flash') throw Error('候选与选版不一致')
for (const file of ['demo-cache.json', 'vault-cache.json']) {
  const path = new URL('server/data/' + file, root)
  const old = await readFile(path, 'utf8')
  const backup = new URL('server/data/forge-cache/before-selection-' + file, root)
  await writeFile(backup, old, { flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error })
  const rows = JSON.parse(old).map(bar => normalizeBar(file === 'demo-cache.json' && bar.front === '缘分' ? candidate : bar))
  await writeFile(path, JSON.stringify(rows, null, 2) + '\n')
  console.log(JSON.stringify({ file, bars: rows.map(bar => ({ word: bar.front, id: bar.id, language: bar.frontLang })) }))
}
