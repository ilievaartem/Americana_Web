'use client'

import { useCallback, useEffect, useState } from 'react'
import { mediaRetentionDays, type EventDecision, type ReviewDetail, type ReviewedAnswer, type ReviewEvent } from '../../shared/assessment'
import { eventNames, formatNames, skillNames } from '../../shared/labels'
import { ReportView } from '../report-view'
import { basePath, messageOf, request } from '../request'
import { attemptStates, dateTime } from './review-workspace'

const reasons: Record<string, string> = {
  'candidate-ended': 'учень завершив достроково', expired: 'час вичерпано', revoked: 'запрошення скасовано', 'server-restarted': 'сервіс перезапущено', 'scoring-failed': 'не вдалося оцінити',
  'tab-hidden': 'вкладка стала неактивною', 'page-left': 'учень залишив сторінку',
}
const details: Record<string, string> = { sideways: 'убік', down: 'униз', up: 'угору', copy: 'копіювання', cut: 'вирізання', paste: 'вставлення', drop: 'перетягування' }
const decisions: [EventDecision, string][] = [['noted', 'Варто уваги'], ['dismissed', 'Хибне']]
const duration = (ms: number) => ms < 60_000 ? `${Math.round(ms / 1000)} с` : `${Math.floor(ms / 60_000)} хв ${Math.round(ms % 60_000 / 1000)} с`
const media = (path: string) => `${basePath}/api/teacher/${path}/`

function answerText({ task, value }: ReviewedAnswer) {
  if (value === null) return 'Пропущено'
  if (typeof value === 'number') return task.options?.[value] ?? ''
  if (!Array.isArray(value)) return String(value)
  if (task.kind === 'multipart') return value.map((entry, index) => `${index + 1}. ${task.parts?.[index].options[Number(entry)] ?? '—'}`).join('\n')
  if (task.kind === 'gaps') return value.map((entry, index) => (task.blanks?.[index].start ?? '') + entry).join(', ')
  return value.map(entry => task.options?.[Number(entry)]).join(task.kind === 'order' ? ' ' : ', ')
}

function EventRow({ event, start, onDecide }: { event: ReviewEvent; start: number; onDecide: (decision: EventDecision) => void }) {
  const facts = [event.detail && details[event.detail], event.durationMs !== null && 'тривалість ' + duration(event.durationMs),
    event.confidence !== null && `впевненість ${Math.round(event.confidence * 100)}%`].filter(Boolean).join(' · ')
  return <li data-decision={event.decision}>
    <span className="event-time">{duration(Math.max(0, event.at - start))}</span>
    <div>
      <strong>{eventNames[event.kind]}</strong>
      <p className="fine">Завдання {event.position} · {dateTime.format(event.at)}{facts && ' · ' + facts}</p>
      {/* A private image served only to the signed-in teacher. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {event.hasPhoto && <img loading="lazy" src={media(`events/${event.id}/photo`)} alt={`Знімок: ${eventNames[event.kind]}, завдання ${event.position}`} />}
      <div className="decision" role="group" aria-label="Висновок викладача">{decisions.map(([value, label]) => <button key={value} type="button" className="text-button" aria-pressed={event.decision === value}
        onClick={() => onDecide(event.decision === value ? 'unreviewed' : value)}>{label}</button>)}</div>
    </div>
  </li>
}

export function AttemptDetail({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<ReviewDetail | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => request<ReviewDetail>('teacher/attempts/' + id).then(setDetail).catch(failure => setError(messageOf(failure))), [id])
  useEffect(() => { void load() }, [load])

  const act = (action: () => Promise<unknown>, after: () => void) => {
    setError('')
    action().then(after).catch(failure => setError(messageOf(failure)))
  }
  if (!detail) return <section className="review-section"><button className="text-button" onClick={onClose}>← До списку</button><p role={error ? 'alert' : 'status'}>{error || 'Завантажуємо…'}</p></section>
  const { events, answers, history, report } = detail
  const finished = detail.status === 'completed' || detail.status === 'interrupted'
  return <section className="review-section review-detail" data-testid="review-detail">
    <button className="text-button" onClick={onClose}>← До списку</button>
    <h1>{detail.candidate || 'Без імені'}</h1>
    <p className="fine">{detail.email && detail.email + ' · '}{dateTime.format(detail.startedAt)} · {attemptStates[detail.status]}{detail.reason && ', ' + (reasons[detail.reason] ?? detail.reason)}</p>
    {error && <p className="error" role="alert">{error}</p>}
    {report ? <ReportView report={report} /> : <p>{detail.level ? `Рівень ${detail.level}. Тест пройдено у попередній версії, тому докладного звіту немає.` : 'Звіту ще немає.'}</p>}

    <section className="integrity" aria-labelledby="events-title">
      <h2 id="events-title">Події під час тесту</h2>
      <p className="fine">Автоматичні спостереження часто помиляються: заважають світло, окуляри, кут камери. Вони не впливають на бал і не доводять порушення. Перегляньте кожне й вирішіть самі. Знімки зберігаються {mediaRetentionDays} днів.</p>
      {events.length ? <ol className="timeline">{events.map(event => <EventRow key={event.id} event={event} start={detail.startedAt}
        onDecide={decision => act(() => request('teacher/events/' + event.id, { body: { decision } }), () => { void load(); onChanged() })} />)}</ol> : <p>Подій немає.</p>}
    </section>

    <details className="entry"><summary>Усі відповіді ({answers.length})</summary>
      <ol className="review-answers">{answers.map((entry, position) => <li key={position}>
        <p className="fine">{skillNames[entry.task.skill]}{entry.task.format && ' · ' + formatNames[entry.task.format]}{entry.credit !== undefined && ` · ${Math.round(entry.credit * 100)}%`}</p>
        <p lang="en">{entry.task.prompt}</p>
        {entry.task.passage && <p className="fine" lang="en">{entry.task.passage}</p>}
        {entry.audio ? <audio controls preload="none" aria-label="Голосова відповідь" src={media(`attempts/${id}/audio/${position}`)} /> : <p className="review-answer" lang="en">{answerText(entry)}</p>}
        {entry.correct && (entry.credit ?? 1) < 1 && <p className="fine">Правильно: <span lang="en">{entry.correct}</span></p>}
      </li>)}</ol>
    </details>
    {history.length > 0 && <section><h2>Попередні спроби</h2><ul className="plain-list">{history.map(item => <li key={item.id}>
      <a href={'#attempt=' + item.id}>{dateTime.format(item.startedAt)}</a> · {item.level ?? 'без рівня'}{item.score !== null && ` · ${item.score} зі 100`}</li>)}</ul></section>}
    {finished && <div className="actions no-print">
      <button className="secondary" onClick={() => window.print()}>Надрукувати</button>
      {(report || detail.reason === 'scoring-failed') && <button className="secondary" onClick={() => { if (window.confirm('Оцінити письмо й говоріння ще раз? Учень і ви отримаєте новий лист.')) act(() => request(`teacher/attempts/${id}/regrade`, { method: 'POST' }), () => { void load(); onChanged() }) }}>Оцінити ще раз</button>}
      <button className="text-button" onClick={() => { if (window.confirm('Видалити спробу разом із відповідями, записами та знімками?')) act(() => request('teacher/attempts/' + id, { method: 'DELETE' }), () => { onClose(); onChanged() }) }}>Видалити спробу</button>
    </div>}
  </section>
}
