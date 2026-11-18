import type { ForgeInput } from '../types'
export type Lang = ForgeInput['sourceLang']
export const languages: Record<Lang, string> = { zh: '中文', en: '英语', yue: '粤语', other: '其他方言' }

export default function LanguagePicker({ label, value, change }: { label: string; value: Lang; change: (v: Lang) => void }) {
  return <label>{label}<select value={value} onChange={e => change(e.target.value as Lang)}>
    {Object.entries(languages).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
  </select></label>
}
