import { useId, useState } from 'react'

export default function SupplementNote() {
  const id = useId()
  const [open, setOpen] = useState(false)
  return <span className="supplement-note" data-open={open}>
    <button type="button" className="unattributed" aria-describedby={id} aria-expanded={open}
      onClick={() => setOpen(value => !value)} onBlur={() => setOpen(false)}
      onKeyDown={event => { if (event.key === 'Escape') setOpen(false) }}>补充说明</button>
    <span id={id} role="tooltip">来自大模型回答</span>
  </span>
}
