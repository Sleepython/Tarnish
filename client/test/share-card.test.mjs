import test from 'node:test'
import assert from 'node:assert/strict'
import { dedicationText, shorten, shareMeanings, shareSource, shareUrl, shareFilename, saveMode, isSafari } from '../src/lib/share-card.ts'

const row = (id, votes, extra = {}) => ({ id, votes, author: '作者', question: '词的意思', url: `https://www.zhihu.com/question/1/answer/${id}`, type: 'Answer', source: 'zhihu_search', ...extra })
const bar = extra => ({ id: 'bar-1', front: '词', lost: [{ meaning: '第一层', cite: ['a'] }, { meaning: '第二层', cite: ['b'] }, { meaning: '第三层', cite: [] }], citations: [row('a', 10), row('b', 20)], ...extra })

test('赠言按 Unicode 字符限制到 20，去掉换行', () => {
  assert.equal(Array.from(dedicationText('😀'.repeat(21))).length, 20)
  assert.equal(dedicationText('甲\n乙'), '甲 乙')
})
test('短文字不截断；长文字优先在范围内的句末截断', () => {
  assert.equal(shorten(' 一个词。 '), '一个词。')
  assert.equal(shorten('第一句。' + '甲'.repeat(70)), '第一句。……')
  assert.equal(shorten('😀'.repeat(70)), '😀'.repeat(60) + '……')
})
test('最终选层优先于候选数组，补足一层且去重', () => {
  assert.deepEqual(shareMeanings(bar({ selected_lost: 2, chosen_lost: [0, 1] })), ['第三层', '第一层'])
  assert.deepEqual(shareMeanings(bar({ selected_lost: 0 })), ['第一层', '第二层'])
})
test('兼容旧单值选层；无效索引与候选数组不会被猜成最终层', () => {
  assert.deepEqual(shareMeanings(bar({ chosen_lost: 1 })), ['第二层', '第一层'])
  assert.deepEqual(shareMeanings(bar({ chosen_lost: [2, 1] })), ['第一层', '第二层'])
  assert.deepEqual(shareMeanings(bar({ selected_lost: 99, chosen_lost: -1 })), ['第一层', '第二层'])
})
test('仅统计被引用且可定位到知乎的条目，文章与回答平等，按赞同排序', () => {
  const b = bar({ citations: [row('a', 10), row('b', 20, { type: 'Article', url: 'https://zhuanlan.zhihu.com/p/123', question: '一篇文章' }), row('c', 9999)] })
  assert.equal(shareSource(b), '依据 @作者《一篇文章》等 2 条知乎讨论')
})
test('过滤本地语料与伪知乎域名，重复 ID 只计一次', () => {
  assert.equal(shareSource(bar({ citations: [row('a', 10, { source: 'local' }), row('b', 100, { url: 'https://zhihu.com.evil.test/123' })] })), '暂无知乎出处，欢迎补充')
  assert.match(shareSource(bar({ citations: [row('a', null), row('a', null)] })), /1 条知乎讨论$/)
})
test('匿名来源不带 @，长标题截短', () => {
  const output = shareSource(bar({ citations: [row('a', null, { author: '知乎用户', question: '甲'.repeat(50) })] }))
  assert.equal(output, '依据 《' + '甲'.repeat(28) + '……》等 1 条知乎讨论')
})
test('生成 hash 详情绝对链接，清理下载文件名中的非法字符', () => {
  assert.equal(shareUrl('bar-1', 'https://example.test'), 'https://example.test/#/bars/bar-1')
  assert.equal(shareFilename('a/b:c'), '失译之银-a_b_c.png')
})
test('微信优先长按；手机支持文件分享才启用；桌面维持下载', () => {
  assert.equal(saveMode('iPhone Safari MicroMessenger', true), 'wechat')
  assert.equal(saveMode('Android Chrome Mobile', true), 'share')
  assert.equal(saveMode('iPhone Safari', false), 'download')
  assert.equal(saveMode('Windows Chrome', true), 'download')
  assert.equal(saveMode('Macintosh Safari', true, 5), 'share')
})
test('仅 Safari 采用双次渲染策略', () => {
  assert.equal(isSafari('Version/18.0 Safari/605'), true)
  assert.equal(isSafari('Chrome/140 Safari/537'), false)
  assert.equal(isSafari('CriOS/140 Safari/605'), false)
})
