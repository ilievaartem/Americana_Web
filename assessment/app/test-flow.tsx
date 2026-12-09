'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Attempt, Result, Task } from '../shared/assessment'
import { Camera } from './camera'

const api = '/english-assessment/api'
const skills = { language: 'Граматика й лексика', reading: 'Читання', listening: 'Аудіювання', writing: 'Письмо' }
const letters = ['A', 'B', 'C', 'D']

async function post(path: string, data?: object): Promise<Attempt> {
  const response = await fetch(api + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (response.status === 410) throw new Error('Час на цю спробу вичерпано. Почніть нову спробу.')
  if (response.status === 409) throw new Error('Відповідь ще обробляється. Спробуйте повторити за кілька секунд.')
  if (!response.ok) throw new Error('Сервіс тимчасово недоступний. Спробуйте ще раз.')
  return response.json()
}

function Clock({ expiresAt }: { expiresAt: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  const time = String(Math.floor(left / 60)) + ':' + String(left % 60).padStart(2, '0')
  return <span className="clock" aria-label={'Залишилось ' + time}>{time}</span>
}

function Question({ task, busy, onAnswer }: { task: Task; busy: boolean; onAnswer: (value: string | number) => void }) {
  const [choice, setChoice] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [audioError, setAudioError] = useState('')
  const [showTranscript, setShowTranscript] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const words = draft.trim().split(/\s+/).filter(Boolean).length

  useEffect(() => {
    heading.current?.focus()
    return () => window.speechSynthesis?.cancel()
  }, [])

  function playAudio() {
    if (!task.audio) return
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setAudioError('Озвучення недоступне в цьому браузері.')
      return
    }
    setAudioError('')
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(task.audio)
    utterance.lang = 'en-US'
    utterance.rate = 0.9
    const english = window.speechSynthesis.getVoices().filter(voice => voice.lang.toLowerCase().startsWith('en'))
    utterance.voice = english.find(voice => voice.localService) ?? english[0] ?? null
    utterance.onerror = event => {
      if (!['canceled', 'interrupted'].includes(event.error)) setAudioError('Не вдалося відтворити аудіо.')
    }
    window.speechSynthesis.speak(utterance)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (task.skill === 'writing') onAnswer(draft)
    else if (choice !== null) onAnswer(choice)
  }

  return <form className="card question" onSubmit={submit}>
    <p className="eyebrow">{skills[task.skill]}</p>
    <h1 ref={heading} tabIndex={-1} lang="en">{task.prompt}</h1>
    {task.passage && <p className="passage" lang="en">{task.passage}</p>}
    {task.audio && <div className="audio">
      <button type="button" className="secondary" onClick={playAudio}>Прослухати</button>
      <button type="button" className="text-button" aria-expanded={showTranscript} onClick={() => setShowTranscript(!showTranscript)}>
        {showTranscript ? 'Приховати текст' : 'Показати текст замість аудіо'}
      </button>
      {audioError && <p role="status">{audioError}</p>}
      {showTranscript && <p className="passage" lang="en">{task.audio}</p>}
    </div>}
    {task.options && <fieldset className="options" disabled={busy}>
      <legend className="sr-only">Варіанти відповіді</legend>
      {task.options.map((option, index) => <label key={option} data-selected={choice === index}>
        <input type="radio" name="answer" checked={choice === index} onChange={() => setChoice(index)} />
        <span className="option-letter" aria-hidden="true">{letters[index]}</span>
        <span lang="en">{option}</span>
      </label>)}
    </fieldset>}
    {task.skill === 'writing' && <div className="writing">
      <label htmlFor="sample">Відповідь англійською</label>
      <textarea id="sample" lang="en" rows={6} maxLength={2000} value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} />
      <span>{words} слів · Не додавайте особистих даних до відповіді.</span>
    </div>}
    <div className="actions">
      <button className="primary" disabled={busy || (task.skill !== 'writing' && choice === null)}>
        {busy ? 'Обробляємо…' : task.skill !== 'writing' ? 'Далі' : draft.trim() ? 'Отримати результат' : 'Пропустити письмо й отримати результат'}
      </button>
      {busy && task.skill === 'writing' && <span role="status">Оцінювання письма може тривати до хвилини.</span>}
    </div>
  </form>
}

function Report({ result, reset }: { result: Result; reset: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  return <section className="card report">
    <p className="eyebrow">Результат тесту</p>
    <div className="result-lead">
      <div className="level">{result.level}</div>
      <div>
        <h1 ref={heading} tabIndex={-1}>Ваш орієнтовний рівень</h1>
        <p>{result.basis === 'ai' ? 'Закриті завдання та оцінка письма ШІ' : 'Оцінка за закритими завданнями'}</p>
      </div>
    </div>
    <dl className="score-list">
      {Object.entries(result.skills).map(([skill, score]) => <div key={skill}>
        <dt>{skills[skill as keyof typeof skills]}</dt><dd>{score.correct} / {score.total}</dd>
      </div>)}
      <div><dt>Письмо</dt><dd>{result.writingLevel ?? 'Без оцінки'}</dd></div>
    </dl>
    <div className="feedback"><strong>Зворотний зв’язок</strong><p>{result.feedback}</p></div>
    <p className="fine">Це вступна оцінка для підбору курсу. Усне мовлення не оцінюється. Якщо ви користувалися текстом замість аудіо, бал за цей розділ також відображає розуміння прочитаного.</p>
    <button className="secondary" onClick={reset}>Пройти ще раз</button>
  </section>
}

export function Assessment() {
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [consent, setConsent] = useState(false)
  const [camera, setCamera] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [tabAway, setTabAway] = useState(false)

  const id = attempt?.id
  const complete = Boolean(attempt?.result)
  useEffect(() => {
    if (!id || complete) return
    const check = () => { if (document.hidden) setTabAway(true) }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [id, complete])

  async function start() {
    setBusy(true)
    setError('')
    try {
      setAttempt(await post('/attempts/'))
      setCamera(consent)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не вдалося почати тест.')
    } finally {
      setBusy(false)
    }
  }

  async function answer(value: number | string) {
    if (!attempt?.task || busy) return
    setBusy(true)
    setError('')
    try {
      const next = await post('/attempts/' + attempt.id + '/answer/', { taskId: attempt.task.id, value })
      if (next.result) setCamera(false)
      setAttempt(next)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не вдалося надіслати відповідь.')
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setAttempt(null)
    setConsent(false)
    setCamera(false)
    setTabAway(false)
    setError('')
  }

  return <main className="shell">
    <header className="header"><div className="brand"><span aria-hidden="true">A</span> Americana</div><span className="header-label">Рівень англійської</span></header>
    {!attempt && <div className="intro-grid">
      <section className="card intro">
        <p className="eyebrow">Вступний тест</p>
        <h1>Знайдіть свій рівень англійської<span>.</span></h1>
        <p className="intro-description">Почніть із коротких завдань. Далі складність зміниться залежно від ваших відповідей.</p>
        <ul className="facts"><li>11 завдань</li><li>До 25 хвилин</li><li>Результат одразу</li></ul>
        <button className="primary" disabled={busy} onClick={start}>{busy ? 'Готуємо тест…' : 'Почати тест'}</button>
      </section>
      <aside className="card rules">
        <h2>Перед початком</h2>
        <ul><li>Відповідайте самостійно, без перекладача й підказок.</li><li>Залишайтеся на вкладці до завершення тесту.</li><li>Наприкінці напишіть коротке повідомлення англійською.</li></ul>
        <label className="consent"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /><span><strong>Увімкнути підказки з камери</strong><small>За бажанням. Кадри обробляються у браузері й не зберігаються. Підказки не впливають на оцінку.</small></span></label>
      </aside>
    </div>}
    {attempt?.task && <>
      <div className="progress">
        <div><label htmlFor="progress">Завдання {attempt.position} з {attempt.total}</label><Clock expiresAt={attempt.expiresAt} /></div>
        <progress id="progress" value={attempt.position - 1} max={attempt.total} />
      </div>
      {tabAway && <div role="status" className="notice">Повернулися до тесту. Залишайтеся на цій вкладці, доки не закінчите.<button className="text-button" onClick={() => setTabAway(false)}>Зрозуміло</button></div>}
      <div className={camera ? 'test-grid has-camera' : 'test-grid'}>
        <Question key={attempt.task.id} task={attempt.task} busy={busy} onAnswer={answer} />
        <Camera enabled={camera} onDisable={() => setCamera(false)} />
      </div>
      <button type="button" className="text-button restart" disabled={busy} onClick={reset}>Завершити спробу</button>
    </>}
    {attempt?.result && <Report result={attempt.result} reset={reset} />}
    {error && <p role="alert" className="error">{error}</p>}
    <footer>Americana English <span>Орієнтовна оцінка за шкалою CEFR</span></footer>
  </main>
}
