import { deviceId } from './device'

export async function askStream(barId: string, question: string, signal: AbortSignal,
  onText: (text: string) => void, onCache: (cached: boolean) => void) {
  const response = await fetch('/api/ask', { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'X-Silver-Device': deviceId() }, body: JSON.stringify({ barId, question }) })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.error || '追问服务暂不可用。')
  }
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('追问服务没有返回流式回答。')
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
            if (event === 'error') throw new Error(data.error || '回答中途出错，请稍后再试。')
            if (event === 'meta') onCache(data.fromCache === true)
            if (event === 'delta' && typeof data.text === 'string') onText(data.text)
            if (event === 'done') return
          }
          event = ''; lines = []
        } else if (line.startsWith('data:')) lines.push(line.slice(5).replace(/^ /, ''))
        else if (line.startsWith('event:')) event = line.slice(6).trim()
      }
      if (done) throw new Error('连接中断，回答未完成。')
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
}
