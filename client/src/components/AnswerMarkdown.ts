import { createElement as h, Fragment, useMemo, type ReactNode } from 'react'
import { marked, type Token, type Tokens } from 'marked'

// 只用 lexer，不调用生成 HTML 的 parse。原始 HTML、图片、链接地址均不进入 DOM。
function render(tokens: Token[]): ReactNode[] {
  return tokens.map((token, key) => {
    const nested: Token[] | undefined = 'tokens' in token ? token.tokens : undefined
    const children = () => render(nested ?? [])
    switch (token.type) {
      case 'html': case 'space': case 'def': return null
      case 'paragraph': return h('p', { key }, ...children())
      case 'heading': return h('h3', { key }, ...children())
      case 'strong': return h('strong', { key }, ...children())
      case 'em': return h('em', { key }, ...children())
      case 'del': return h('del', { key }, ...children())
      case 'br': return h('br', { key })
      case 'hr': return h('hr', { key })
      case 'blockquote': return h('blockquote', { key }, ...children())
      case 'codespan': return h('code', { key }, token.text)
      case 'code': return h('pre', { key }, h('code', null, token.text))
      case 'list': {
        const list = token as Tokens.List
        return h(list.ordered ? 'ol' : 'ul', { key, ...(list.ordered ? { start: Number(list.start) || 1 } : {}) },
          ...list.items.map((item, index) => h('li', { key: index }, ...render(item.tokens))))
      }
      case 'link': return h(Fragment, { key }, ...children())
      case 'image': return h(Fragment, { key }, token.text)
      case 'text': case 'escape':
        return h(Fragment, { key }, nested ? children() : token.text)
      default: return h(Fragment, { key }, typeof token.raw === 'string' ? token.raw : '')
    }
  })
}

export default function AnswerMarkdown({ text }: { text: string }) {
  const nodes = useMemo(() => render(marked.lexer(text, { gfm: true, breaks: true })), [text])
  return h('div', { className: 'ask-answer' }, ...nodes)
}
