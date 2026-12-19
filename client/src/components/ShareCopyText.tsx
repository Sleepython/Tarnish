export default function ShareCopyText({ text, manual = false }: { text: string; manual?: boolean }) {
  return <label className="share-copy-text">
    <span>{manual ? '长按或选中文字手动复制' : '朋友圈配文'}</span>
    <textarea readOnly value={text} aria-label={manual ? '手动复制文案' : '朋友圈配文'}
      onFocus={event => event.target.select()} rows={4} />
  </label>
}
