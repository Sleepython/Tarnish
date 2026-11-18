// 源码上传前构造白名单目录；密钥只交给云托管的环境变量配置。
import { cp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import dotenv from 'dotenv'

const root = fileURLToPath(new URL('../../', import.meta.url))
const config = { ...dotenv.parse(await readFile(join(root, '.env'))), ...process.env }
const source = join(root, '.cloudbase-source', String(Date.now()))
await mkdir(source, { recursive: true })
const files = ['Dockerfile', '.dockerignore', 'package.json', 'package-lock.json',
  'client/package.json', 'client/index.html', 'client/tsconfig.json', 'client/vite.config.ts',
  'server/package.json', 'server/tsconfig.json', 'server/start.mjs',
  'server/data/corpus.json', 'server/data/demo-cache.json', 'server/data/vault-cache.json', 'server/data/vault-archive.json']
for (const file of files) {
  await mkdir(join(source, file, '..'), { recursive: true })
  await cp(join(root, file), join(source, file))
}
for (const directory of ['client/src', 'client/public', 'server/src', 'server/data/opencc']) {
  await cp(join(root, directory), join(source, directory), { recursive: true,
    filter: path => !/(?:^|[\\/])\.env(?:\.|$)|\.(?:psd|ai)$/i.test(path) }).catch(error => {
    if (directory !== 'client/public' || error.code !== 'ENOENT') throw error
  })
}
const secretKeys = ['LLM_API_KEY', 'FALLBACK_LLM_API_KEY', 'MIMO_API_KEY', 'ZHIHU_ACCESS_SECRET', 'CLOUDBASE_APIKEY', 'TCB_SECRET_ID', 'TCB_SECRET_KEY']
const secrets = secretKeys.map(key => config[key]).filter(value => value?.length >= 8)
async function inspect(directory) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name)
    if (item.isDirectory()) await inspect(path)
    else {
      const contents = await readFile(path)
      if (secrets.some(value => contents.includes(Buffer.from(value)))) throw Error('上传目录发现密钥，已停止')
    }
  }
}
await inspect(source)
console.log('上传白名单和密钥检查通过：', source)
if (process.argv.includes('--prepare-only')) process.exit(0)
if (!config.TCB_ENV_ID || !config.CLOUDBASE_APIKEY) throw Error('请先配置完整 TCB_ENV_ID 和专用 CLOUDBASE_APIKEY')
const env = Object.fromEntries(['LLM_PROVIDER', 'LLM_BASE_URL', 'LLM_MODEL', 'LLM_API_KEY', 'FALLBACK_PROVIDER',
  'ROUND1_TEMPERATURE', 'ROUND2_TEMPERATURE', 'ROUND2_TOP_P',
  'LLM_AUTH_HEADER', 'FALLBACK_LLM_BASE_URL', 'FALLBACK_LLM_MODEL', 'FALLBACK_LLM_API_KEY', 'FALLBACK_LLM_AUTH_HEADER',
  'ZHIHU_ACCESS_SECRET', 'ZHIHU_KB_ID', 'RETRIEVER', 'TCB_ENV_ID', 'CLOUDBASE_APIKEY', 'TCB_SECRET_ID', 'TCB_SECRET_KEY']
  .filter(key => config[key]).map(key => [key, config[key]]))
Object.assign(env, { STORE: 'cloudbase', LIVE_MODE: 'true', DEMO_MODE: config.DEMO_MODE || 'false',
  FORGE_DAILY_LIMIT: config.FORGE_DAILY_LIMIT || '300', ASK_DAILY_LIMIT: config.ASK_DAILY_LIMIT || '80', PORT: '8787' })
const cli = config.CLOUDBASE_CLI_PATH || (process.platform === 'win32'
  ? join(process.env.APPDATA, 'npm/node_modules/@cloudbase/cli/bin/tcb') : undefined)
if (!cli) throw Error('请通过 CLOUDBASE_CLI_PATH 指定全局 CloudBase CLI 的 bin/tcb 路径')
// CLI --env-params 是全量替换，先回读合并，避免删除控制台新增的变量。
const read = args => JSON.parse(execFileSync(process.execPath, [cli, ...args, '--json'],
  { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })).data
const listed = read(['cloudrun', 'list', '-e', env.TCB_ENV_ID, '--service-name', 'silver'])
let remoteEnv = {}
if (listed.ServerList.some(service => service.ServerName === 'silver')) {
  const detail = read(['cloudrun', 'detail', '-e', env.TCB_ENV_ID, '-s', 'silver'])
  remoteEnv = JSON.parse(detail.ServerConfig.EnvParams || '{}')
  secrets.push(...Object.entries(remoteEnv).filter(([key, value]) => /key|secret|token|password/i.test(key) && typeof value === 'string' && value.length >= 8).map(([, value]) => value))
}
env.KANSHAN_PROPS = config.KANSHAN_PROPS ?? remoteEnv.KANSHAN_PROPS ?? 'true'
const args = [cli, 'cloudrun', 'deploy', '-e', env.TCB_ENV_ID, '-s', 'silver', '--source', source,
  '--port', '8787', '--min-num', '1', '--max-num', '1', '--open-access-types', 'PUBLIC',
  '--env-params', JSON.stringify({ ...remoteEnv, ...env }), '--force', '--yes', '--wait']
const child = spawn(process.execPath, args, { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
function output(stream) {
  let pending = ''
  const print = line => console.log(secrets.reduce((text, value) => text.replaceAll(value, '[REDACTED]'), line))
  stream.on('data', chunk => { pending += chunk; const lines = pending.split('\n'); pending = lines.pop(); lines.forEach(print) })
  stream.on('end', () => { if (pending) print(pending) })
}
output(child.stdout)
output(child.stderr)
child.on('error', () => { console.error('CloudBase CLI 无法启动'); process.exitCode = 1 })
child.on('exit', code => { process.exitCode = code ?? 1 })
