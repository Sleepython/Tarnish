// 按 SSE 空行分帧；TextDecoder 跨网络分块保留中文字符，注释心跳不作为数据。
export async function* sseFrames(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = '', event = '', lines: string[] = []
  try {
    for (;;) {
      const { done, value } = await reader.read()
      pending += decoder.decode(value, { stream: !done })
      if (pending.length > 128_000) throw new Error('流式响应单帧过大')
      let index: number
      while ((index = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, index).replace(/\r$/, '')
        pending = pending.slice(index + 1)
        if (!line) {
          if (lines.length) yield { event, data: lines.join('\n') }
          event = ''; lines = []
        } else if (line.startsWith('data:')) lines.push(line.slice(5).replace(/^ /, ''))
        else if (line.startsWith('event:')) event = line.slice(6).trim()
      }
      if (done) break
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
}
