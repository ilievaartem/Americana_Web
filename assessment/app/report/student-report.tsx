'use client'

import { useEffect, useState } from 'react'
import type { Report } from '../../shared/assessment'
import { Frame } from '../frame'
import { ReportView } from '../report-view'
import { messageOf, request } from '../request'

const storageKey = 'assessment-report'
const date = new Intl.DateTimeFormat('uk', { dateStyle: 'long' })

/** Opens with the private link from the student's email. */
export function StudentReport() {
  const [token, setToken] = useState('')
  const [data, setData] = useState<{ candidate: string; finishedAt: number; report: Report } | null>(null)
  const [message, setMessage] = useState('Відкриваємо звіт…')

  useEffect(() => {
    const fromLink = /^#t=([\w-]{32})$/.exec(window.location.hash)?.[1]
    if (fromLink) {
      sessionStorage.setItem(storageKey, fromLink)
      history.replaceState(null, '', window.location.pathname)
    }
    const secret = fromLink ?? sessionStorage.getItem(storageKey) ?? ''
    request<NonNullable<typeof data>>('report', { headers: { 'X-Report-Token': secret } })
      .then(found => { setToken(secret); setData(found) })
      .catch(() => setMessage('Звіт недоступний. Він міг бути видалений, або посилання неповне.'))
    const reopen = () => { if (window.location.hash.startsWith('#t=')) window.location.reload() }
    window.addEventListener('hashchange', reopen)
    return () => window.removeEventListener('hashchange', reopen)
  }, [])

  async function erase() {
    if (!window.confirm('Видалити звіт, відповіді, записи та знімки назавжди? Викладач теж втратить до них доступ.')) return
    try {
      await request('report', { method: 'DELETE', headers: { 'X-Report-Token': token } })
      sessionStorage.removeItem(storageKey)
      setData(null)
      setMessage('Усі дані цього тесту видалено.')
    } catch (failure) { window.alert(messageOf(failure)) }
  }

  return <Frame label="Звіт учня">
    {data ? <section className="report">
      <p className="section-label">{date.format(data.finishedAt)}</p>
      <h1>{data.candidate ? `${data.candidate}, ваш результат` : 'Ваш результат'}</h1>
      <ReportView report={data.report} />
      <div className="actions no-print">
        <button className="secondary" onClick={() => window.print()}>Надрукувати</button>
        <button className="text-button" onClick={erase}>Видалити мої дані</button>
      </div>
    </section> : <p className="setup report" role="status">{message}</p>}
  </Frame>
}
