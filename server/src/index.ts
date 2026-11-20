import { fileURLToPath } from 'node:url'
import { accessSync } from 'node:fs'
import dotenv from 'dotenv'
import express from 'express'
import { z } from 'zod'
import { createRoutes } from './routes.js'
import { createStore } from './stores/index.js'
import { readVaultSeeds } from './demo.js'
import { securityHeaders } from './security.js'

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) })
const port = z.coerce.number().int().min(1).max(65535).parse(process.env.PORT ?? 8787)
const app = express()
app.disable('x-powered-by')
// VPS 只经 Caddy 一跳访问，且容器不映射宿主机端口；直连部署保持默认 0。
app.set('trust proxy', z.coerce.number().int().min(0).max(1).parse(process.env.TRUST_PROXY_HOPS ?? 0))
app.use(securityHeaders)

app.use('/api', createRoutes(createStore(), await readVaultSeeds()))
const production = process.env.NODE_ENV === 'production'
if (production) {
  const clientDist = new URL('../../client/dist/', import.meta.url)
  accessSync(new URL('index.html', clientDist))
  app.use(express.static(fileURLToPath(clientDist), {
    setHeaders(res, path) {
      // 入口每次重新取得，只有 Vite 带内容哈希的产物长期缓存。
      res.setHeader('Cache-Control', /[\\/]assets[\\/].+-[\w-]+\.[\w]+$/.test(path)
        ? 'public, max-age=31536000, immutable' : 'no-store')
    },
  }))
}

const host = production ? '0.0.0.0' : '127.0.0.1'
app.listen(port, host, (error) => {
  if (error) {
    console.error(error.message)
    process.exit(1)
  }
  console.log(`Silver listening at http://${host}:${port}`)
})
