// 视觉验收专用：只读本地成功记录，不加载 .env，也没有生成或检索入口。
import express from 'express'
import { readFile, readdir } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve, sep } from 'node:path'
import { createStore } from '../dist/stores/index.js'
import { createRoutes } from '../dist/routes.js'
import { readVaultSeeds } from '../dist/demo.js'

const cache = new URL('../data/forge-cache/', import.meta.url)
const seeds = await readVaultSeeds()
const bars = [...seeds]
for (const file of await readdir(cache)) {
  if (!file.endsWith('.json')) continue
  const { data } = JSON.parse(await readFile(new URL(file, cache), 'utf8'))
  if (data?.result && !seeds.some(seed => seed.front === data.result.front && seed.frontLang === data.result.frontLang && seed.backLang === data.result.backLang)) bars.push(data.result)
}
bars.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
const root = process.env.PREVIEW_DATA_DIR
  ? pathToFileURL(resolve(process.env.PREVIEW_DATA_DIR) + sep)
  : new URL('../data/preview/', import.meta.url)
const store = createStore(process.env.PREVIEW_STORE || 'file', root)
function displayBar(bar) {
  return { ...bar, citations: bar.citations.map(({ context, ...row }) => ({
    ...row, excerpt: Array.from(row.excerpt).slice(0, 100).join(''),
  })) }
}
for (const bar of bars) await store.save(displayBar(bar))
const app = express()
app.use(express.json({ limit: '8kb' }))
app.post('/api/forge', async (req, res) => {
  const { word, sourceLang, targetLang } = req.body
  const bar = bars.find(b => b.front === word && b.frontLang === sourceLang && b.backLang === targetLang)
  if (!bar) return res.status(404).json({ error: '离线预览：没有这个词和语言对的缓存。' })
  await new Promise(resolve => setTimeout(resolve, Number(process.env.PREVIEW_DELAY_MS ?? 0)))
  res.json({ ...((await store.getBar(bar.id)) || displayBar(bar)), fromCache: true })
})
// 复用实际银库和投票 API。预览中的写入进入独立目录。
app.use('/api', (req, res, next) => {
  if (/^\/(?:config|health|bars(?:\/[^/]+(?:\/vote)?)?)$/.test(req.path)) return next()
  return res.status(404).json({ error: '离线预览没有此接口。' })
}, createRoutes(store, seeds))
app.use('/api', (_req, res) => res.status(404).json({ error: '离线预览仅支持读取缓存银条。' }))
app.use(express.static(fileURLToPath(new URL('../../client/dist/', import.meta.url))))
const server = app.listen(Number(process.env.PREVIEW_PORT ?? 4176), '127.0.0.1', () =>
  console.log('离线预览：http://127.0.0.1:' + server.address().port))
