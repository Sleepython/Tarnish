import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import dotenv from 'dotenv'

// Windows 官方安装位置。只把项目的知乎凭据交给 CLI 子进程。
const cliHome = process.env.ZHIHU_CLI_HOME || join(process.env.LOCALAPPDATA, 'ZhihuCLI')
const env = { ...process.env }
if (!env.ZHIHU_ACCESS_SECRET) {
  try {
    const config = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)))
    if (config.ZHIHU_ACCESS_SECRET) env.ZHIHU_ACCESS_SECRET = config.ZHIHU_ACCESS_SECRET
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}
const result = spawnSync(join(cliHome, 'current', 'zhihu-cli.exe'), process.argv.slice(2), {
  env, stdio: 'inherit',
})
if (result.error) console.error('无法启动知乎 CLI，请检查本机安装路径。')
process.exitCode = result.status ?? 1
