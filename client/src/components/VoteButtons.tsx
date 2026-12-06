import { useRef, useState, type FormEvent } from 'react'
import { voteBar } from '../api'
import ShareButton from './ShareButton'
import type { SilverBar, Vote } from '../types'
import { useAuth } from '../lib/auth'

export default function VoteButtons({ bar, onChange }: { bar: SilverBar; onChange: (bar: SilverBar) => void }) {
  const { enabled, user } = useAuth()
  const [editing, setEditing] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const pending = useRef(false)

  async function vote(type: Vote['type']) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      onChange(await voteBar(bar.id, { type, ...(type === 'challenge' ? { note: note.trim() } : {}) }))
      setMessage(type === 'endorse' ? '已记录你的认可' : '已记录你的质疑')
      setEditing(false)
      setNote('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '投票失败，请重试。')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  function challenge(event: FormEvent) {
    event.preventDefault()
    void vote('challenge')
  }
  return <div className="votes">
    <div className="vote-actions">
      <button disabled={busy} onClick={() => void vote('endorse')}><span>{`认可 · ${bar.endorse}`}</span></button>
      <button disabled={busy} aria-expanded={editing} onClick={() => setEditing(true)}><span>{`质疑 · ${bar.challenge}`}</span></button>
      <ShareButton bar={bar} />
    </div>
    {enabled && !user && <p className="login-vote-hint"><a href="/api/auth/login">用知乎登录</a><span>，让投票更可信；也可以直接投票。</span></p>}
    {editing && <form className="challenge-form" onSubmit={challenge}>
      <label><span>你是怎样理解这个词的？</span>
        <textarea autoFocus rows={3} maxLength={500} value={note} disabled={busy} onChange={event => setNote(event.target.value)} placeholder="可以补充你的理解（选填，最多 500 字）" />
      </label>
      <div className="vote-actions"><button disabled={busy} className="primary">{busy ? '提交中…' : '提交质疑'}</button>
        <button type="button" disabled={busy} onClick={() => setEditing(false)}>取消</button></div>
    </form>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="error">{error}</p>}
  </div>
}
