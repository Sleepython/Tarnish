import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import AnswerMarkdown from '../../client/src/components/AnswerMarkdown.ts'

const html = text => renderToStaticMarkup(createElement(AnswerMarkdown, { text }))
test('Markdown 加粗、嵌套有序/无序列表、单换行与段落', () => {
  const result = html('**词义**\n下一行\n\n3. 第一项\n4. 第二项\n   - 子项\n\n- 用法一\n- 用法二')
  assert.match(result, /<strong>词义<\/strong><br\/>下一行/)
  assert.match(result, /<ol start="3">/)
  assert.match(result, /<ul><li>子项<\/li><\/ul>/)
  assert.match(result, /<li>用法一<\/li><li>用法二<\/li>/)
})
test('原始 HTML、事件、危险 URL、图片均不能形成可执行 DOM', () => {
  const attack = '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n<svg onload=alert(1)>x</svg>\n\n'
    + '[点击](javascript:alert%281%29) ![图片](https://tracker.invalid/a)\n\n正常 **文字** 与 <b onclick="alert(1)">内联</b>'
  const result = html(attack)
  assert.doesNotMatch(result, /<(script|img|svg|iframe|style|a)\b|\son\w+=|javascript:|tracker\.invalid/i)
  assert.match(result, /正常 <strong>文字<\/strong>/)
  assert.match(html('`<img src=x onerror=alert(1)>`'), /&lt;img/)
  // 对流式半截标签同样验证，不只检查最终字符串。
  for (let i = 1; i <= attack.length; i++) assert.doesNotMatch(html(attack.slice(0, i)), /<(script|img|svg|iframe|style|a)\b|<[^>]*\son\w+=/i)
})
