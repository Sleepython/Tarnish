import test from 'node:test'
import assert from 'node:assert/strict'
import { cardMeaning, dedicationText, shareMeanings, shareSource, fitShareSource, shareExportDate, shareUrl, shareFilename, saveMode, isSafari } from '../src/lib/share-card.ts'

const row = (id, votes, extra = {}) => ({ id, votes, author: '作者', question: '词的意思', url: `https://www.zhihu.com/question/1/answer/${id}`, type: 'Answer', source: 'zhihu_search', ...extra })
const bar = extra => ({ id: 'bar-1', front: '词', lost: [{ meaning: '第一层', cite: ['a'] }, { meaning: '第二层', cite: ['b'] }, { meaning: '第三层', cite: [] }], citations: [row('a', 10), row('b', 20)], ...extra })

test('分享日期按北京时间跨日，日期补零且不带前缀', () => {
  assert.equal(shareExportDate(new Date('2026-11-21T15:59:59Z')), '2026-11-21')
  assert.equal(shareExportDate(new Date('2026-11-21T16:00:00Z')), '2026-11-22')
  assert.equal(shareExportDate(new Date('2026-12-31T16:00:00Z')), '2027-01-01')
})

test('底栏出处只按完整作者名截断，不添加省略号，保留所有状态', () => {
  const base = '出自 3 位知乎答主的讨论'
  const source = base + ' · @带有空格 的完整昵称 等'
  const status = '成色存疑 · 意义仍在讨论中'
  const full = source + ' · ' + status
  assert.equal(fitShareSource(source, status, text => text.length <= full.length), full)
  const reduced = base + ' · ' + status
  assert.equal(fitShareSource(source, status, text => text.length <= full.length - 1), reduced)
  assert.equal(fitShareSource(base + ' · @' + '很长'.repeat(100), status, text => text.length <= 40), reduced)
  assert.equal(fitShareSource(base + ' · @唯一作者', '', text => text.length <= base.length), base)
})

test('无署名出处保留原文；无法放入时明确失败而非截断状态或名字', () => {
  assert.equal(fitShareSource('暂无知乎出处，欢迎补充', '成色存疑', () => true), '暂无知乎出处，欢迎补充 · 成色存疑')
  assert.throws(() => fitShareSource('出自 1 位知乎答主的讨论 · @作者', '意义仍在讨论中', () => false), /出处行无法排入图片/)
})

test('赠言按 Unicode 字符限制到 20，去掉换行', () => {
  assert.equal(Array.from(dedicationText('😀'.repeat(21))).length, 20)
  assert.equal(dedicationText('甲\n乙'), '甲 乙')
})
test('缘分第一层去掉套话，保留原引号，在冒号前结束', () => {
  assert.equal(cardMeaning('译成 fate 后，丢掉了“缘”字里丝线相牵、关系如线缠绕的具体意象：fate 只讲命运的安排，没有“一根线把两个人系起来”的可触画面。'), '“缘”字里丝线相牵、关系如线缠绕的具体意象')
})
test('最终选层优先于候选数组，只显示一层', () => {
  assert.deepEqual(shareMeanings(bar({ selected_lost: 2, chosen_lost: [0, 1] })), ['第三层'])
  assert.deepEqual(shareMeanings(bar({ selected_lost: 0 })), ['第一层'])
})
test('兼容旧单值选层；无效索引与候选数组不会被猜成最终层', () => {
  assert.deepEqual(shareMeanings(bar({ chosen_lost: 1 })), ['第二层'])
  assert.deepEqual(shareMeanings(bar({ chosen_lost: [2, 1] })), ['第一层'])
  assert.deepEqual(shareMeanings(bar({ selected_lost: 99, chosen_lost: -1 })), ['第一层'])
})
test('仅统计被引用且可定位到知乎的条目，文章与回答平等，按赞同排序', () => {
  const b = bar({ citations: [row('a', 10), row('b', 20, { author: '旺财', type: 'Article', url: 'https://zhuanlan.zhihu.com/p/123', question: '一篇文章' }), row('c', 9999)] })
  assert.equal(shareSource(b), '出自 2 位知乎答主的讨论 · @旺财 等')
})
test('过滤本地语料与伪知乎域名，重复 ID 只计一次', () => {
  assert.equal(shareSource(bar({ citations: [row('a', 10, { source: 'local' }), row('b', 100, { url: 'https://zhihu.com.evil.test/123' })] })), '暂无知乎出处，欢迎补充')
  assert.equal(shareSource(bar({ citations: [row('a', null), row('a', null)] })), '出自 1 位知乎答主的讨论 · @作者')
})
test('匿名来源不带 @，不显示标题；已知同名作者合并计数', () => {
  const output = shareSource(bar({ citations: [row('a', null, { author: '知乎用户', question: '甲'.repeat(50) })] }))
  assert.equal(output, '出自 1 位知乎答主的讨论')
  assert.equal(shareSource(bar({ citations: [row('a', 1, { author: '' })] })), '出自 1 位知乎答主的讨论')
  assert.equal(shareSource(bar()), '出自 1 位知乎答主的讨论 · @作者')
})

test('只署名最高赞答主，有其他作者加等；最高赞匿名时省略署名', () => {
  const b = bar({ lost: [{ meaning: '意思', cite: ['a', 'b', 'c', 'd'] }], citations: [
    row('a', 100, { author: '知乎用户' }), row('b', 30, { author: ' @旺财 ' }),
    row('c', 20, { author: '旺财' }), row('d', 10, { author: '小明' }), row('e', 999, { author: '未被引用' }),
  ] })
  assert.equal(shareSource(b), '出自 3 位知乎答主的讨论')
  b.citations[0].votes = 0
  assert.equal(shareSource(b), '出自 3 位知乎答主的讨论 · @旺财 等')
})

test('居場所第一层在分号前结束，第二层只在引号外逗号截断', () => {
  assert.equal(cardMeaning('翻译成“容身之处”后，丢失了“居場所”在日语中兼指社会位置、身份定位与阶级关系的含义；原词可写汉字而用注音另标“クラス”。'), '“居場所”在日语中兼指社会位置、身份定位与阶级关系的含义')
  assert.equal(cardMeaning('翻译成“容身之处”后，丢失了“能感到安心感、归属感，并能够肯定、发挥自己才能的地方”这一心理学层面的完整定义，只剩“有地方待”的空间义。'), '“能感到安心感、归属感，并能够肯定、发挥自己才能的地方”这一心理学层面的完整定义')
})

test('英文原词按完整分句收短，没有套话的意义只去掉尾部解释', () => {
  assert.equal(cardMeaning('翻译成“译者”后，丢失了 traduttore 与 traditore 之间几乎同音押韵、字母构成近似的双关谐趣；原文靠声音上的迷惑性。'), 'traduttore 与 traditore 之间几乎同音押韵、字母构成近似的双关谐趣')
  assert.equal(cardMeaning('把“溯”字里逆水行舟、迎流而上的身体动作抹平了：译成 trace back to 后只剩抽象线索。'), '把“溯”字里逆水行舟、迎流而上的身体动作抹平了')
})

test('覆盖三种翻译前缀、四种丢失动词及可选引号', () => {
  for (const prefix of ['译成', '翻译成', '译为']) for (const loss of ['丢掉了', '丢失了', '失去了', '少了']) {
    for (const back of ['fate', '“fate”', '「fate」', '"fate"']) assert.equal(cardMeaning(`${prefix}${back}后，${loss}关系感。更多内容`), '关系感')
  }
})

test('引号内的句号、冒号、分号和顿号不切开；嵌套引号保持完整', () => {
  assert.equal(cardMeaning('带有“你说：好；我说：行。”的对白感；后续'), '带有“你说：好；我说：行。”的对白感')
  assert.equal(cardMeaning('保留「内层“话；语”与句。末」的画面：后续'), '保留「内层“话；语”与句。末」的画面')
  assert.equal(cardMeaning('带有"感受：安心；惆怅。"的语气。后续'), '带有"感受：安心；惆怅。"的语气')
})

test('超过 48 字退到最后一个引号外的逗号或顿号，不加省略号', () => {
  assert.equal(cardMeaning('甲'.repeat(20) + '，' + '乙'.repeat(20) + '、' + '丙'.repeat(20)), '甲'.repeat(20) + '，' + '乙'.repeat(20))
  assert.equal(cardMeaning('短句……。'), '短句')
  assert.equal(cardMeaning('😀'.repeat(48)), '😀'.repeat(48))
  assert.equal(cardMeaning('甲'.repeat(49)), undefined)
  assert.equal(cardMeaning('“' + '甲'.repeat(20) + '，' + '乙'.repeat(40) + '”'), undefined)
})

test('没有完整断点时换用下一层，全部不合格则不编造或硬截', () => {
  const lost = [{ meaning: '甲'.repeat(49), cite: [] }, { meaning: '下一层的完整意思。后续', cite: [] }]
  assert.deepEqual(shareMeanings(bar({ lost })), ['下一层的完整意思'])
  assert.deepEqual(shareMeanings(bar({ selected_lost: 1, lost: [lost[1], lost[0]] })), ['下一层的完整意思'])
  assert.deepEqual(shareMeanings(bar({ lost: [lost[0]] })), [])
  assert.deepEqual(shareMeanings(bar({ lost: [] })), [])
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
