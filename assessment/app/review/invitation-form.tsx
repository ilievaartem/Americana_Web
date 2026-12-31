'use client'

import { useState, type FormEvent } from 'react'
import { extraTimeOptions } from '../../shared/assessment'
import { messageOf, request } from '../request'

const empty = { candidate: '', email: '', days: 7, extraTime: 1, verifyEmail: false, camera: true, send: true }

export function InvitationForm({ canSend, onIssued }: { canSend: boolean; onIssued: (link: string, sent: boolean) => void }) {
  const [form, setForm] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const change = (part: Partial<typeof empty>) => setForm({ ...form, ...part })
  const send = canSend && form.send && Boolean(form.email.trim())

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { candidate, email, days, extraTime, verifyEmail, camera } = form
      const { link } = await request<{ link: string }>('teacher/invitations', { body: { candidate, email, days, send, settings: { extraTime, verifyEmail, camera } } })
      setForm(empty)
      onIssued(link, send)
    } catch (failure) { setError(messageOf(failure)) } finally { setBusy(false) }
  }

  return <form className="writing invitation-form" onSubmit={submit}>
    <div><label htmlFor="candidate-name">Ім’я учня, необов’язково</label><input id="candidate-name" value={form.candidate} maxLength={100} onChange={event => change({ candidate: event.target.value })} /></div>
    <div><label htmlFor="candidate-email">Пошта учня, необов’язково</label><input id="candidate-email" type="email" value={form.email} onChange={event => change({ email: event.target.value })} /></div>
    <details>
      <summary>Налаштування</summary>
      <div className="settings">
        <label>Термін дії<select value={form.days} onChange={event => change({ days: Number(event.target.value) })}>{[1, 3, 7, 14, 30].map(days => <option key={days} value={days}>{days} дн.</option>)}</select></label>
        <label>Час на завдання<select value={form.extraTime} onChange={event => change({ extraTime: Number(event.target.value) })}>{extraTimeOptions.map(time => <option key={time} value={time}>{time === 1 ? 'Звичайний' : '× ' + String(time).replace('.', ',')}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={form.camera} onChange={event => change({ camera: event.target.checked })} />Спостереження камерою</label>
        <label className="check"><input type="checkbox" checked={form.verifyEmail} onChange={event => change({ verifyEmail: event.target.checked })} />Підтвердження пошти кодом</label>
      </div>
    </details>
    {canSend && form.email.trim() && <label className="check"><input type="checkbox" checked={form.send} onChange={event => change({ send: event.target.checked })} />Надіслати запрошення поштою</label>}
    <button className="primary" disabled={busy}>Створити запрошення</button>
    {error && <p className="error" role="alert">{error}</p>}
  </form>
}
