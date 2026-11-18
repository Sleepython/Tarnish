export default function WordInput({ value, change }: { value: string; change: (s: string) => void }) {
  return <label>要刻下的词<input required value={value} placeholder="例如：缘分" autoComplete="off"
    onChange={e => change(e.target.value)} /></label>
}
