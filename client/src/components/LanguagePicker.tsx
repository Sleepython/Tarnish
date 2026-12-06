import type { ForgeInput } from '../types'
export type Lang = ForgeInput['sourceLang']
export const languages: Record<Lang, string> = { zh: '中文', en: '英语', yue: '粤语', ja: '日语', it: '意大利语', other: '其他语言' }

export default function LanguagePicker({ label, value, change, automatic = false }: {
  label: string; value: Lang; change: (v: Lang) => void; automatic?: boolean
}) {
  return <label><span className="language-label"><span>{label}</span>{automatic && <small className="auto-language">自动识别</small>}</span>
    <select aria-label={label} value={value} onChange={e => change(e.target.value as Lang)}>
    {Object.entries(languages).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
  </select></label>
}
