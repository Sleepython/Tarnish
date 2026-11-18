export const models = [
  { model: 'deepseek-flash', base: 'https://api.deepseek.com', keyName: 'LLM_API_KEY', auth: 'bearer', reuse: true },
  { model: 'deepseek-v4-pro', base: 'https://api.deepseek.com', keyName: 'LLM_API_KEY', auth: 'bearer' },
  { model: 'mimo-v2.6-pro', base: 'https://api.xiaomimimo.com/v1', keyName: 'MIMO_API_KEY', auth: 'api-key' },
  { model: 'mimo-v2.6-flash', base: 'https://api.xiaomimimo.com/v1', keyName: 'MIMO_API_KEY', auth: 'api-key' },
]

export function createTransport(config, key, onResponse, fetcher = fetch) {
  if (!models.some(m => m.model === config.model && m.base === config.base && m.auth === config.auth)) throw Error('未授权的模型或地址')
  if (!key) throw Error('缺少本地凭据')
  const headers = { 'Content-Type': 'application/json', ...(config.auth === 'api-key' ? { 'api-key': key } : { Authorization: 'Bearer ' + key }) }
  return async (_config, messages) => {
    const startedAt = new Date().toISOString()
    const response = await fetcher(config.base + '/chat/completions', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000), headers,
      body: JSON.stringify({ model: config.model, messages, stream: false, temperature: 0.7,
        response_format: { type: 'json_object' }, thinking: { type: 'disabled' } }),
    })
    if (!response.ok) { await onResponse({ startedAt, httpStatus: response.status }); throw Error('模型服务 HTTP ' + response.status) }
    const body = await response.json()
    await onResponse({ startedAt, httpStatus: response.status, id: body.id, responseModel: body.model,
      usage: body.usage ?? null, finishReason: body.choices?.[0]?.finish_reason })
    const content = body.choices?.[0]?.message?.content
    if (typeof content !== 'string') throw Error('模型响应缺少正文')
    return content
  }
}
