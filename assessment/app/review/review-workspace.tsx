'use client'

import { useState, type FormEvent } from 'react'
import { reviewRetentionDays, type ReviewDetail, type ReviewedAnswer, type ReviewSummary } from '../../shared/assessment'

const root = '/english-assessment/api/review'
const labels = { active: 'Триває', completed: 'Завершено', interrupted: 'Перервано' }
const exitLabels = {
  'tab-hidden': 'Вкладка стала неактивною',
  'page-left': 'Учасник залишив або оновив сторінку',
  'candidate-ended': 'Учасник завершив спробу достроково',
  'expired': 'Час спроби вичерпано',
  'server-restarted': 'Сервіс перезапущено під час спроби',
}
const eventLabels: Record<string, string> = {
  sideways: 'Погляд убік', down: 'Погляд униз', up: 'Погляд угору',
  copy: 'Копіювання заблоковано', cut: 'Вирізання заблоковано',
  paste: 'Вставлення заблоковано', drop: 'Перетягування заблоковано',
}
const dateTime = new Intl.DateTimeFormat('uk', { dateStyle: 'medium', timeStyle: 'short' })

async function reviewRequest<T>(path: string, key: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch(root + path, {
    method,
    headers: { Authorization: 'Bearer ' + key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  if (response.status === 401) throw new Error('Неправильний ключ викладача.')
  if (response.status === 503) throw new Error('Перегляд тимчасово недоступний. Перевірте налаштування або обсяг архіву.')
  if (!response.ok) throw new Error('Дію не виконано. Оновіть список і спробуйте ще раз.')
  return response.status === 204 ? undefined as T : response.json()
}

function AnswerEntry({ entry }: { entry: ReviewedAnswer }) {
  const { task, value, credit } = entry
  const prefix = '/english-assessment'
  return <>
    <p lang="en"><strong>{task.prompt}</strong></p>
    {task.passage && <p className="fine" lang="en">{task.passage}</p>}
    {task.imageSrc && (
      // The task image is a local asset shipped with the question bank.
      // eslint-disable-next-line @next/next/no-img-element
      <img className="task-image" src={prefix + task.imageSrc} alt={task.imageAlt ?? 'Зображення із завдання'} />
    )}
    {task.audioSrc && <audio controls preload="none" src={prefix + task.audioSrc} aria-label="Аудіо завдання" />}
    {typeof value === 'object'
      ? <audio controls preload="none" aria-label="Голосова відповідь" src={`data:${value.mimeType};base64,${value.audioBase64}`} />
      : <p className="review-answer" lang="en">{typeof value === 'number' ? task.options?.[value] : value}</p>}
    {credit !== undefined && <p className="fine">Бал {new Intl.NumberFormat('uk', { maximumFractionDigits: 2 }).format(credit)} з 1</p>}
  </>
}

export function ReviewWorkspace() {
  const [key, setKey] = useState('')
  const [signedIn, setSignedIn] = useState(false)
  const [attempts, setAttempts] = useState<ReviewSummary[]>([])
  const [detail, setDetail] = useState<ReviewDetail | null>(null)
  const [candidate, setCandidate] = useState('')
  const [invitation, setInvitation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await action() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Не вдалося виконати дію.') }
    finally { setBusy(false) }
  }

  async function refresh() {
    setAttempts(await reviewRequest<ReviewSummary[]>('/attempts/', key))
  }

  function signIn(event: FormEvent) {
    event.preventDefault()
    void run(async () => { await refresh(); setSignedIn(true) })
  }

  function issue(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      setInvitation('')
      const { code } = await reviewRequest<{ code: string }>('/invitations/', key, 'POST', { candidate })
      setInvitation(code)
      setCandidate('')
    })
  }

  return <main className="shell">
    <header className="header"><span className="header-label">Americana English</span><span>Перегляд спроб</span></header>
    {!signedIn ? <section className="setup review-login">
      <h1>Кабінет викладача</h1>
      <form className="writing invite-field" onSubmit={signIn}>
        <label htmlFor="review-key">Ключ викладача</label>
        <input id="review-key" type="password" autoComplete="current-password" value={key} onChange={event => setKey(event.target.value)} required />
        <button className="primary" disabled={busy}>Увійти</button>
      </form>
    </section> : <section className="report review-workspace">
      <div className="review-toolbar">
        <h1>Спроби тесту</h1>
        <button className="text-button" disabled={busy} onClick={() => {
          setDetail(null); setAttempts([]); setInvitation(''); setCandidate(''); setKey(''); setSignedIn(false)
        }}>Вийти</button>
      </div>
      <form className="writing invite-field" onSubmit={issue}>
        <label htmlFor="candidate-name">Ім’я або ідентифікатор учасника</label>
        <input id="candidate-name" value={candidate} onChange={event => setCandidate(event.target.value)} maxLength={100} required />
        <button className="primary" disabled={busy || !candidate.trim()}>Створити запрошення</button>
      </form>
      {invitation && <div className="notice" role="status">
        Передайте учаснику цей одноразовий код. Він дійсний 7 днів.
        <div><code data-testid="invitation-code">{invitation}</code></div>
      </div>}
      <div className="review-toolbar">
        <p className="fine">Історія, відповіді та знімки зберігаються до {reviewRetentionDays} днів.</p>
        <button className="secondary" disabled={busy} onClick={() => void run(async () => {
          await refresh()
          if (detail) setDetail(await reviewRequest<ReviewDetail>('/attempts/' + detail.id + '/', key))
        })}>Оновити</button>
      </div>
      {!attempts.length && <p>Спроб ще немає.</p>}
      <ul className="review-attempts">
        {attempts.map(item => <li key={item.id}>
          <button type="button" className="secondary" disabled={busy} aria-pressed={detail?.id === item.id}
            onClick={() => void run(async () => setDetail(await reviewRequest<ReviewDetail>('/attempts/' + item.id + '/', key)))}>
            <strong>{item.candidate}</strong><span>{dateTime.format(item.startedAt)} · {labels[item.status]} · {item.answerCount} відповідей</span>
          </button>
        </li>)}
      </ul>
      {detail && <section className="feedback review-detail" data-testid="review-detail" aria-label="Відомості про спробу">
        <h2>{detail.candidate}</h2>
        <p>{labels[detail.status]}{detail.reason && ' · ' + exitLabels[detail.reason]}{detail.result && ' · CEFR ' + detail.result.level}</p>
        {detail.result?.analysis && <dl className="analysis-list">
          <div><dt>Що вдалося</dt><dd>{detail.result.analysis.strengths}</dd></div>
          <div><dt>Над чим попрацювати</dt><dd>{detail.result.analysis.priority}</dd></div>
          <div><dt>Вправа</dt><dd>{detail.result.analysis.practice}</dd></div>
        </dl>}
        <h3>Події під час тесту</h3>
        <p className="fine">Напрямок погляду визначається приблизно. Оцінка CEFR залежить від мовних відповідей.</p>
        {detail.events.length ? <ul className="review-events">
          {detail.events.map((event, index) => <li key={index}>
            <p>{dateTime.format(event.at)} · Завдання {event.position} · {eventLabels[event.detail]}</p>
            {event.photo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={'data:image/jpeg;base64,' + event.photo} alt={eventLabels[event.detail] + ', завдання ' + event.position} />
            )}
          </li>)}
        </ul> : <p>Подій немає.</p>}
        <h3>Відповіді учасника</h3>
        {detail.answers.length ? <ol className="review-answers">
          {detail.answers.map(entry => <li key={entry.task.id}><AnswerEntry entry={entry} /></li>)}
        </ol> : <p>Відправлених відповідей немає.</p>}
        {detail.status !== 'active' && <button className="secondary" disabled={busy} onClick={() => {
          if (!window.confirm('Видалити цю спробу разом із відповідями та знімками?')) return
          void run(async () => {
            await reviewRequest('/attempts/' + detail.id + '/', key, 'DELETE')
            setDetail(null)
            await refresh()
          })
        }}>Видалити спробу</button>}
      </section>}
    </section>}
    {error && <p className="error" role="alert">{error}</p>}
  </main>
}
