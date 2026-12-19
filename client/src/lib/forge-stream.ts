import type { ForgeStage, ForgeProgress, SilverBar } from '../../../server/src/stores/types'
import {validProgress} from './forge-progress'

export async function readForgeStream(response: Response, onStage: (stage: ForgeStage) => void,onProgress?:(event:ForgeProgress)=>void): Promise<SilverBar & { fromCache?: boolean; cacheReason?: string }> {
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw Error(data.error || '刻银服务暂不可用。')
  }
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) throw Error('刻银服务未返回阶段信息。')
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let pending = '', event = '', lines: string[] = []
  try {
    for (;;) {
      const { value, done } = await reader.read()
      pending += decoder.decode(value, { stream: !done })
      let index: number
      while ((index = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, index).replace(/\r$/, '')
        pending = pending.slice(index + 1)
        if (!line) {
          if (lines.length) {
            const data = JSON.parse(lines.join('\n'))
            if (event === 'error') throw Error(data.error || '刻银失败，请稍后重试。')
            if (event === 'stage' && ['search','select-back','analysis','magic'].includes(data.stage)) onStage(data.stage)
            if (event === 'progress' && validProgress(data)) onProgress?.(data)
            if (event === 'result' && typeof data.id === 'string') return data
          }
          event = ''; lines = []
        } else if (line.startsWith('data:')) lines.push(line.slice(5).replace(/^ /, ''))
        else if (line.startsWith('event:')) event = line.slice(6).trim()
      }
      if (done) throw Error('连接中断，未收到刻银结果。')
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
}
