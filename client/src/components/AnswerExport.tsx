import { useState } from 'react'
export default function AnswerExport({ answer }: { answer: string }) {
  const [status, setStatus] = useState('')
  return <details><summary>查看知乎回答草稿</summary><p className="answer-text">{answer}</p>
    <button className="secondary" type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(answer); setStatus('已复制回答') }
      catch { setStatus('无法访问剪贴板，请选中正文复制。') }
    }}>复制回答</button> <span role="status">{status}</span>
  </details>
}
