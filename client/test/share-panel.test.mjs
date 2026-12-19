import test from 'node:test'
import assert from 'node:assert/strict'
import { shareCaption, isWechat, canShareImage, copyText, nativeShare } from '../src/lib/share-panel.ts'
const bar = { front: 'serendipity', back: '意外发现', magic: '让错过的相遇重新发生', lost: [
  { meaning: '第一层', cite: [] }, { meaning: '译成“意外发现”后，丢失了不期而遇的惊喜；第二句话', cite: [] }
], selected_lost: 1 }
const url = 'https://silver.icarusea.qzz.io/#/bars/12345678-1234-1234-1234-123456789abc'
const count = text => Array.from(text).length

test('两种配文使用前两层可见意义，保留原词、译词及银条完整链接', () => {
  const zhihu = shareCaption(bar, url, 'general')
  assert.match(zhihu, /serendipity → 意外发现/)
  assert.match(zhihu, /翻译丢掉的是：第一层；译成/)
  assert.ok(zhihu.includes(url)); assert.doesNotMatch(zhihu, /黑客松|(?:^|\n)#/); assert.ok(count(zhihu) <= 200)
  const moments = shareCaption(bar, url, 'moments')
  assert.match(moments, /^serendipity → 意外发现：翻译丢掉了第一层；/)
  assert.ok(count(moments) <= 80); assert.doesNotMatch(moments, /https:|#|巴别塔/)
})

test('超长意义和魔法按 Unicode 字符截断，总长含标点、换行和链接', () => {
  const long = { ...bar, front: '词😀', back: 'word', selected_lost: 0,
    lost: [{ meaning: '意'.repeat(45) + '，' + '义'.repeat(150), cite: [] }], magic: '😀'.repeat(300) }
  const zhihu = shareCaption(long, url, 'general')
  assert.ok(count(zhihu) <= 200); assert.ok(zhihu.includes(url)); assert.ok(zhihu.includes('词😀 → word'))
  assert.ok(count(zhihu.split('翻译丢掉的是：')[1].split('\n')[0]) <= 60)
  const moments = shareCaption(long, url, 'moments')
  assert.ok(count(moments) <= 80); assert.ok(count(moments.split('翻译丢掉了')[1].split('。')[0]) <= 30)
  assert.doesNotMatch(zhihu + moments, /\uFFFD/)
})

test('配文不依赖 selected 或 answer；隐藏层跳过、超长第一层按预算截断', () => {
  assert.match(shareCaption({ ...bar, selected_lost: undefined }, url, 'general'), /第一层/)
  assert.match(shareCaption({ ...bar, selected_lost: 0, lost: [{ ...bar.lost[0], hidden: true }, bar.lost[1]] }, url, 'moments'), /不期而遇/)
  assert.match(shareCaption({ ...bar, selected_lost: 0, lost: [{ meaning: '甲'.repeat(200), cite: [] }, bar.lost[1]] }, url, 'moments'), /甲/)
})

test('去掉描述中的小说名字；固定词与链接太长时明确失败，不截断原词和链接', () => {
  assert.doesNotMatch(shareCaption({ ...bar, magic: '《巴别塔》巴别塔里的效果' }, url, 'general'), /巴别塔/)
  assert.throws(() => shareCaption({ ...bar, front: '长'.repeat(200) }, url, 'moments'), /太长/)
  assert.throws(() => shareCaption(bar, url + 'x'.repeat(300), 'general'), /太长/)
})

test('微信 UA 包括 iOS、Android、大小写；普通 Safari 和 Chrome 不误判', () => {
  for (const ua of ['iPhone MicroMessenger/8', 'Android MicroMessenger/8', 'micromessenger']) assert.equal(isWechat(ua), true)
  for (const ua of ['iPhone Safari', 'Android Chrome', '']) assert.equal(isWechat(ua), false)
})

test('更多只在文件可分享时可用，缺少能力、抛错或拒绝均隐藏', () => {
  const file = new File(['png'], 'card.png', { type: 'image/png' })
  assert.equal(canShareImage(file, { share() {}, canShare({ files }) { return files[0] === file } }), true)
  for (const nav of [{}, { share() {} }, { canShare: () => true }, { share() {}, canShare: () => false }, { share() {}, canShare() { throw Error() } }]) assert.equal(canShareImage(file, nav), false)
  assert.equal(canShareImage(undefined, { share() {}, canShare: () => true }), false)
})

function fakeDocument(result = true) {
  const calls = []
  const input = { style: {}, focus() { calls.push('focus') }, select() { calls.push('select') }, setSelectionRange(a, b) { calls.push([a, b]) }, remove() { calls.push('remove') } }
  const dialog = { appendChild(node) { assert.equal(node, input); calls.push('dialog') } }
  const doc = { activeElement: { focus() { calls.push('restore') } }, body: { appendChild() { throw Error('inert body') } }, querySelectorAll: () => [dialog], createElement: () => input,
    execCommand(command) { calls.push(command); if (result === 'throw') throw Error(); return result } }
  return { doc, calls, input }
}

test('剪贴板第一层成功不触碰 DOM', async () => {
  assert.equal(await copyText('原文', { clipboard: { async writeText(value) { assert.equal(value, '原文') } } }, {}), 'clipboard')
})
test('剪贴板拒绝或不存在时，立即在 modal 内使用 textarea，清理并恢复焦点', async () => {
  for (const nav of [{}, { clipboard: { async writeText() { throw Error('denied') } } }]) {
    const { doc, calls, input } = fakeDocument()
    assert.equal(await copyText('原文😀', nav, doc), 'legacy')
    assert.equal(input.value, '原文😀'); assert.equal(input.readOnly, true)
    assert.deepEqual(calls, ['dialog', 'focus', 'select', [0, 4], 'copy', 'remove', 'restore'])
  }
})
test('剪贴板两种 API 都失败时返回手动复制，异常和 false 均处理', async () => {
  for (const failure of [false, 'throw']) {
    const { doc, calls } = fakeDocument(failure)
    assert.equal(await copyText('原文', {}, doc), 'manual')
    assert.deepEqual(calls.slice(-2), ['remove', 'restore'])
  }
})
test('原生分享携带图片、标题、链接；用户取消不报错，其他失败可提示', async () => {
  const data = { files: [new File(['png'], 'card.png')], title: '失译之银', url }
  assert.equal(await nativeShare(data, { async share(value) { assert.deepEqual(value, data) } }), 'shared')
  assert.equal(await nativeShare(data, { async share() { throw { name: 'AbortError' } } }), 'cancelled')
  assert.equal(await nativeShare(data, { async share() { throw { name: 'NotAllowedError' } } }), 'failed')
})
