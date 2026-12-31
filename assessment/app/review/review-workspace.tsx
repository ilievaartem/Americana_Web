'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { reportRetentionDays, type Invitation, type InvitationState, type ReviewSummary } from '../../shared/assessment'
import { Frame } from '../frame'
import { messageOf, request, RequestError } from '../request'
import { AttemptDetail } from './attempt-detail'
import { InvitationForm } from './invitation-form'
import { QuestionBank } from './question-bank'

export type Overview = { attempts: ReviewSummary[]; invitations: Invitation[]; mail: { configured: boolean; teacher: boolean; waiting: number; failed: number } }
export const dateTime = new Intl.DateTimeFormat('uk', { dateStyle: 'medium', timeStyle: 'short' })
export const attemptStates = { active: 'Триває', grading: 'Оцінюється', completed: 'Завершено', interrupted: 'Перервано' }
const invitationNames: Record<InvitationState, string> = { pending: 'Очікує', started: 'Розпочато', completed: 'Завершено', expired: 'Прострочено', revoked: 'Скасовано' }
const tabs = { results: 'Результати', invitations: 'Запрошення', items: 'Нові питання' }
type Tab = keyof typeof tabs

export function Issued({ link, sent }: { link: string; sent: boolean }) {
  const [copied, setCopied] = useState(false)
  return <div className="issued" role="status">
    <p>{sent ? 'Запрошення надіслано. Це саме посилання:' : 'Передайте це посилання учневі. Показуємо його лише раз.'}</p>
    <code data-testid="invitation-link">{link}</code>
    <button type="button" className="secondary" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}>{copied ? 'Скопійовано' : 'Копіювати'}</button>
  </div>
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      await request('teacher/session', { body: { key } })
      onDone()
    } catch (failure) { setError(failure instanceof RequestError && failure.status === 401 ? 'Неправильний ключ викладача.' : messageOf(failure)) }
  }
  return <section className="setup report">
    <h1>Кабінет викладача</h1>
    <form className="writing invite-field" onSubmit={submit}>
      <label htmlFor="review-key">Ключ викладача</label>
      <input id="review-key" type="password" autoComplete="current-password" value={key} onChange={event => setKey(event.target.value)} required />
      <button className="primary">Увійти</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  </section>
}

export function ReviewWorkspace() {
  const [data, setData] = useState<Overview | null>(null)
  const [signedOut, setSignedOut] = useState(false)
  const [tab, setTab] = useState<Tab>('results')
  const [selected, setSelected] = useState<string | null>(null)
  const [issued, setIssued] = useState<{ link: string; sent: boolean } | null>(null)
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')

  const refresh = useCallback(() => request<Overview>('teacher/overview').then(found => {
    setData(found)
    setSignedOut(false)
  }).catch(failure => {
    if (failure instanceof RequestError && failure.status === 401) {
      setData(null)
      setSignedOut(true)
    } else setError(messageOf(failure))
  }), [])
  useEffect(() => {
    // The teacher's email links straight to one attempt.
    const open = () => {
      const id = /^#attempt=([\w-]{36})$/.exec(window.location.hash)?.[1] ?? null
      setSelected(id)
      if (id) setTab('results')
    }
    open()
    void refresh()
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [refresh])

  const run = (action: () => Promise<void>) => {
    setError('')
    action().then(refresh).catch(failure => setError(messageOf(failure)))
  }
  const close = () => { history.replaceState(null, '', window.location.pathname); setSelected(null) }

  if (!data) return <Frame label="Кабінет викладача">{signedOut ? <SignIn onDone={refresh} /> : <p className="setup report" role={error ? 'alert' : 'status'}>{error || 'Завантажуємо…'}</p>}</Frame>
  const matches = (item: { candidate: string; email: string }) => (item.candidate + ' ' + item.email).toLowerCase().includes(search.trim().toLowerCase())
  const { mail } = data
  return <Frame label="Кабінет викладача">
    <div className="review-toolbar tabs">
      <nav aria-label="Розділи">{(Object.keys(tabs) as Tab[]).map(name => <button key={name} type="button" className="tab" aria-current={tab === name ? 'page' : undefined}
        onClick={() => { setTab(name); close() }}>{tabs[name]}</button>)}</nav>
      <div><button className="text-button" onClick={() => void refresh()}>Оновити</button> <button className="text-button" onClick={() => run(async () => { await request('teacher/session', { method: 'DELETE' }) })}>Вийти</button></div>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {!mail.configured && <p className="notice">Поштовий сервер не налаштовано. Листи чекають у черзі: {mail.waiting}.</p>}
    {mail.configured && !mail.teacher && <p className="notice">Адресу викладача не вказано, тому звіти приходять лише учням.</p>}
    {mail.failed > 0 && <p className="notice">Не вдалося доставити листів: {mail.failed}. Перевірте налаштування пошти.</p>}

    {tab === 'results' && (selected
      ? <AttemptDetail key={selected} id={selected} onClose={close} onChanged={refresh} />
      : <section className="review-section">
        <div className="review-toolbar"><h1>Результати</h1><label className="search"><span className="sr-only">Пошук за ім’ям або поштою</span>
          <input type="search" placeholder="Ім’я або пошта" value={search} onChange={event => setSearch(event.target.value)} /></label></div>
        {data.attempts.filter(matches).length ? <div className="table-wrap"><table>
          <thead><tr><th>Учень</th><th>Дата</th><th>Стан</th><th>Рівень</th><th>Події</th></tr></thead>
          <tbody>{data.attempts.filter(matches).map(item => <tr key={item.id}>
            <td><a href={'#attempt=' + item.id}>{item.candidate || 'Без імені'}</a><span className="fine">{item.email}</span></td>
            <td>{dateTime.format(item.startedAt)}</td><td>{attemptStates[item.status]}</td>
            <td>{item.level ? <><strong>{item.level}</strong>{item.score !== null && ` · ${item.score}`}</> : '—'}</td><td>{item.eventCount || '—'}</td>
          </tr>)}</tbody></table></div>
          : <p>{search ? 'Нічого не знайдено.' : 'Спроб ще немає. Створіть запрошення, щоб учень міг почати.'}</p>}
        <p className="fine">Результати зберігаються {reportRetentionDays} днів, потім видаляються автоматично.</p>
      </section>)}

    {tab === 'invitations' && <section className="review-section">
      <h1>Запрошення</h1>
      <InvitationForm canSend={mail.configured} onIssued={(link, sent) => { setIssued({ link, sent }); void refresh() }} />
      {issued && <Issued key={issued.link} {...issued} />}
      {data.invitations.length > 0 && <div className="table-wrap"><table>
        <thead><tr><th>Учень</th><th>Стан</th><th>Діє до</th><th>Дії</th></tr></thead>
        <tbody>{data.invitations.map(item => <tr key={item.id} data-state={item.state}>
          <td>{item.candidate || 'Без імені'}<span className="fine">{item.email}</span></td>
          <td>{invitationNames[item.state]}</td><td>{dateTime.format(item.expiresAt)}</td>
          <td><div className="row-actions">
            {['pending', 'expired'].includes(item.state) && <button className="text-button" onClick={() => run(async () => {
              const send = Boolean(item.email && mail.configured)
              const { link } = await request<{ link: string }>(`teacher/invitations/${item.id}/resend`, { body: { send } })
              setIssued({ link, sent: send })
            })}>{item.email && mail.configured ? 'Надіслати знову' : 'Нове посилання'}</button>}
            {['pending', 'started', 'expired'].includes(item.state) && <button className="text-button" onClick={() => {
              if (window.confirm(item.state === 'started' ? 'Скасувати запрошення й перервати тест учня?' : 'Скасувати запрошення?')) run(async () => { await request(`teacher/invitations/${item.id}/revoke`, { method: 'POST' }) })
            }}>Скасувати</button>}
            {item.attemptId && <a href={'#attempt=' + item.attemptId}>Відкрити спробу</a>}
          </div></td></tr>)}</tbody></table></div>}
    </section>}
    {tab === 'items' && <QuestionBank />}
  </Frame>
}
