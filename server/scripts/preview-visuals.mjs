// 视觉验收专用：只读本地成功记录，不加载 .env，也没有生成或检索入口。
import express from 'express'
import { readFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const cache = new URL('../data/forge-cache/', import.meta.url)
const bars = []
for (const file of await readdir(cache)) {
  if (!file.endsWith('.json')) continue
  const { data } = JSON.parse(await readFile(new URL(file, cache), 'utf8'))
  if (data?.result) bars.push(data.result)
}
bars.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
const app = express()
app.use(express.json({ limit: '8kb' }))
app.get('/api/config', (_req, res) => res.json({ store: 'file', loginEnabled: false }))
app.post('/api/forge', async (req, res) => {
  const { word, sourceLang, targetLang } = req.body
  const bar = bars.find(b => b.front === word && b.frontLang === sourceLang && b.backLang === targetLang)
  if (!bar) return res.status(404).json({ error: '离线预览：没有这个词和语言对的缓存。' })
  await new Promise(resolve => setTimeout(resolve, Number(process.env.PREVIEW_DELAY_MS ?? 0)))
  res.json({ ...bar, citations: bar.citations.map(({ context, ...row }) => ({
    ...row, excerpt: Array.from(row.excerpt).slice(0, 100).join(''),
  })), fromCache: true })
})
app.use('/api', (_req, res) => res.status(404).json({ error: '离线预览仅支持读取缓存银条。' }))
app.use(express.static(fileURLToPath(new URL('../../client/dist/', import.meta.url))))
const server = app.listen(Number(process.env.PREVIEW_PORT ?? 4176), '127.0.0.1', () =>
  console.log('离线预览：http://127.0.0.1:' + server.address().port))
