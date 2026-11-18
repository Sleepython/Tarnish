import test from 'node:test'
import assert from 'node:assert/strict'
import { citationText } from '../src/retrievers/types.ts'

test('简繁、日文新旧字形、大小写与全角匹配；截取保留原文', () => {
  for (const [word, variant] of [
    ['居場所', '居场所'], ['居场所', '居場所'], ['缘分', '緣分'],
    ['图书馆', '図書館'], ['圖書館', '图书馆'], ['serendipity', 'ＳＥＲＥＮＤＩＰＩＴＹ'],
  ]) {
    const text = '前'.repeat(500) + variant + '后'.repeat(500)
    const result = citationText(text, word)
    assert.ok(result.excerpt.includes(variant))
    assert.ok(result.context.includes(variant))
    assert.equal(Array.from(result.excerpt).length, 100)
    assert.equal(Array.from(result.context).length, 400)
    assert.ok(text.includes(result.context))
  }
})

test('首次变体优先于后面的原词；首尾补足长度；Unicode 不截半个字符', () => {
  const text = '🌿'.repeat(250) + '居场所' + '后'.repeat(500) + '居場所'
  const result = citationText(text, '居場所')
  assert.ok(result.context.includes('居场所'))
  assert.ok(!result.context.includes('居場所'))
  assert.equal(Array.from(result.context).length, 400)
  for (const text of ['居場所' + '后'.repeat(500), '前'.repeat(500) + '居場所']) {
    const result = citationText(text, '居場所')
    assert.equal(Array.from(result.context).length, 400)
    assert.ok(result.excerpt.includes('居場所'))
  }
  assert.deepEqual(citationText('短文', '未找到'), { excerpt: '短文', context: '短文' })
  assert.equal(citationText('🌿'.repeat(450), '未找到').context, '🌿'.repeat(400))
})
