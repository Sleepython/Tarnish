import test from 'node:test'
import assert from 'node:assert/strict'
import { detectLanguage, initialLanguage, languageReducer } from '../../client/src/lib/language.ts'

test('本地识别优先级与已知拉丁词限制', () => {
  for (const [word, expected] of [['缘分', 'zh'], ['serendipity', 'en'], ['捱', 'yue'], ['居場所', 'ja'],
    ['traduttore', 'en'], ['ありがとう', 'ja'], ['カタカナ', 'ja'], ['駅売読', 'ja'], ['佢嘢咗冇唔啲喺', 'yue'],
    ['国家学校会体届', 'zh'], ['😀123', 'other'], ['café', 'en'], ['捱かな', 'ja'], ['捱hello', 'yue']])
    assert.equal(detectLanguage(word), expected, word)
})
test('目标默认值、手动锁定两个下拉框、清空恢复和互换锁定', () => {
  const input = (state, value) => languageReducer(state, { type: 'input', value })
  let state = input(initialLanguage, '居場所')
  assert.deepEqual([state.source, state.target, state.automatic], ['ja', 'zh', true])
  state = input(state, '缘分')
  assert.deepEqual([state.source, state.target], ['zh', 'en'])
  for (const field of ['source', 'target']) {
    const manual = languageReducer(state, { type: 'manual', field, value: 'it' })
    const changed = input(manual, 'serendipity')
    assert.equal(changed.automatic, false)
    assert.deepEqual([changed.source, changed.target], [manual.source, manual.target])
    const cleared = input(changed, '')
    assert.deepEqual(cleared, initialLanguage)
    assert.deepEqual(input(cleared, '捱'), { word: '捱', source: 'yue', target: 'zh', automatic: true })
  }
  assert.deepEqual(languageReducer(state, { type: 'swap' }), { word: '缘分', source: 'en', target: 'zh', automatic: false })
})
