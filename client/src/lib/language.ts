import type { ForgeInput } from '../types'
type Lang = ForgeInput['sourceLang']

// 这是输入提示，不是语言鉴定；单个拉丁词（如 traduttore）仍需手动选语言。
export function detectLanguage(word: string): Lang {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}ー]/u.test(word)) return 'ja'
  if (/[場駅売読図書気広楽円発変帰実対働込畑辻峠榊栃]/u.test(word)) return 'ja'
  if (/[佢嘢咗冇唔捱啲喺]/u.test(word)) return 'yue'
  if (/\p{Script=Han}/u.test(word)) return 'zh'
  if (/\p{Script=Latin}/u.test(word)) return 'en'
  return 'other'
}
export type LanguageState = { word: string; source: Lang; target: Lang; automatic: boolean }
export const initialLanguage: LanguageState = { word: '', source: 'zh', target: 'en', automatic: true }
type Action = { type: 'input'; value: string } | { type: 'manual'; field: 'source' | 'target'; value: Lang } | { type: 'swap' }
export function languageReducer(state: LanguageState, action: Action): LanguageState {
  if (action.type === 'manual') return { ...state, [action.field]: action.value, automatic: false }
  if (action.type === 'swap') return { ...state, source: state.target, target: state.source, automatic: false }
  if (!action.value.trim()) return { ...initialLanguage, word: action.value }
  if (!state.automatic) return { ...state, word: action.value }
  const source = detectLanguage(action.value)
  return { word: action.value, source, target: source === 'zh' ? 'en' : 'zh', automatic: true }
}
