// 只读复现默认域名的浏览器导航 / API 请求差异；不携带确认 Cookie，不修改云配置。
import https from 'node:https'
import { writeFile } from 'node:fs/promises'

const targets = [
  ['cloudrun', 'https://silver-349758-11-1533880294.sh.run.tcloudbase.com/'],
  ['hosting', 'https://immediate-tiger-d2fjiga1ecfdc2aa-1533880294.tcloudbaseapp.com/'],
]
const rows = []
for (const [resource, url] of targets) {
  for (const mode of ['navigate', 'cors']) {
    rows.push(await new Promise((resolve, reject) => {
      const req = https.get(url, { headers: { 'Sec-Fetch-Mode': mode, 'Accept': 'text/html', 'User-Agent': 'Silver-ReadOnly-Verification/1.0' } }, res => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', chunk => { body += chunk })
        res.on('end', () => resolve({ resource, url, mode, status: res.statusCode,
          title: body.match(/<title>([^<]*)<\/title>/)?.[1] ?? null,
          hasReminder: body.includes('确定访问') && body.includes('页面访问提示'),
          contentDisposition: res.headers['content-disposition'] ?? null }))
      })
      req.setTimeout(15000, () => req.destroy(Error('probe timeout')))
      req.on('error', reject)
    }))
  }
}
const report = { checkedAt: new Date().toISOString(), cookieSent: false, configurationChanged: false, rows }
await writeFile(new URL('../../verification/default-domains.json', import.meta.url), JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report, null, 2))
