import { createElement as h, Fragment, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { marked, type Token, type Tokens } from 'marked'

const subscribe = () => () => {}
const browserSnapshot = () => true
const serverSnapshot = () => false
function TextLeaf({ text }: { text: string }) {
  // Translation mutates browser DOM only. Keep static server rendering unchanged;
  // useSyncExternalStore also preserves the initial server markup during hydration.
  const browser = useSyncExternalStore(subscribe, browserSnapshot, serverSnapshot)
  return browser ? h('span', null, text) : h(Fragment, null, text)
}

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
      case 'image': return h(TextLeaf, { key, text: token.text })
      case 'text': case 'escape':
        // A stable host owns each changing text leaf: browser translation may replace
        // its Text with <font>, but React can still replace the span or its textContent.
        return nested ? h(Fragment, { key }, ...children()) : h(TextLeaf, { key, text: token.text })
      default: return h(TextLeaf, { key, text: typeof token.raw === 'string' ? token.raw : '' })
    }
  })
}

export default function AnswerMarkdown({ text }: { text: string }) {
  const nodes = useMemo(() => render(marked.lexer(text, { gfm: true, breaks: true })), [text])
  return h('div', { className: 'ask-answer' }, ...nodes)
}
