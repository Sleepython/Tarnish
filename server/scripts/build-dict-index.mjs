// Python's standard-library SQLite builder streams the large local JSONL files.
// No network, dotenv, application caches or model clients are loaded here.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const script = fileURLToPath(new URL('../../scripts/build-dictionaries.py', import.meta.url))
const result = spawnSync(process.env.PYTHON || 'python', [script, ...process.argv.slice(2)], { stdio: 'inherit' })
if (result.error) console.error('Cannot start local Python dictionary builder:', result.error.message)
process.exitCode = result.status ?? 1
