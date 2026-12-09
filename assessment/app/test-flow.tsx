'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { Answer, Attempt, Result, Task, VoiceAnswer } from '../shared/assessment'
import { Camera, type CameraStatus } from './camera'
import { Recorder } from './recorder'

const basePath = '/english-assessment'
const skills = { reading: 'Читання', listening: 'Аудіювання', writing: 'Письмо', speaking: 'Говоріння' } as const
const skillList = Object.keys(skills) as (keyof typeof skills)[]
const exerciseFormats = [
  ['Читання', 'Прочитайте текст і виберіть відповідь.'],
  ['Аудіювання', 'Прослухайте уривки та запишіть почуте.'],
  ['Письмо', 'Напишіть дві короткі відповіді англійською.'],
  ['Говоріння', 'Опишіть фото й запишіть відповідь на запитання.'],
]

async function post(path: string, data: object): Promise<Attempt> {
  const response = await fetch(basePath + '/api' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (response.status === 410) throw new Error('Час на цю спробу вичерпано. Почніть нову спробу.')
  if (response.status === 409) throw new Error('Відповідь ще обробляється. Спробуйте повторити за кілька секунд.')
  if (response.status === 413) throw new Error('Запис завеликий. Запишіть коротшу відповідь.')
  if (response.status === 400) throw new Error('Відповідь не прийнято. Перевірте дані або спробуйте перезаписати голос.')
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

function Question({ task, busy, blocked, stream, last, onAnswer }: {
  task: Task
  busy: boolean
  blocked: boolean
  stream: MediaStream | null
  last: boolean
  onAnswer: (value: Answer) => void
}) {
  const [choice, setChoice] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [voice, setVoice] = useState<VoiceAnswer | null>(null)
  const [audioError, setAudioError] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const words = draft.trim().split(/\s+/).filter(Boolean).length
  const textAnswer = task.kind === 'writing' || task.kind === 'dictation'
  const answer = task.kind === 'choice' ? choice : task.kind === 'speaking' ? voice : draft.trim() || null

  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!busy && !blocked && answer !== null) onAnswer(answer)
  }

  return <form className="question content-transition" onSubmit={submit}>
    <p className="section-label">{skills[task.skill]}</p>
    <h1 ref={heading} tabIndex={-1} lang="en">{task.prompt}</h1>
    {task.guidance && <p className="form-note">{task.guidance}</p>}
    {task.passage && <p className="passage" lang="en">{task.passage}</p>}
    {task.imageSrc && (
      // The image is a local assessment prompt with no network dependency.
      // eslint-disable-next-line @next/next/no-img-element
      <img className="task-image" src={basePath + task.imageSrc} alt={task.imageAlt ?? 'Фото для завдання'} />
    )}
    {task.audioSrc && <div className="audio-prompt">
      <audio controls controlsList="nodownload" preload="metadata" src={basePath + task.audioSrc} aria-label="Аудіо завдання" onError={() => setAudioError(true)} />
      {audioError && <p role="alert" className="form-note">Не вдалося завантажити аудіо. Почніть нову спробу, коли відновиться з’єднання.</p>}
    </div>}
    {task.options && <fieldset className="options" disabled={busy}>
      <legend className="sr-only">Варіанти відповіді</legend>
      {task.options.map((option, index) => <label key={option} data-selected={choice === index}>
        <input type="radio" name="answer" checked={choice === index} onChange={() => setChoice(index)} />
        <span className="option-letter" aria-hidden="true">{String.fromCharCode(65 + index)}</span>
        <span lang="en">{option}</span>
      </label>)}
    </fieldset>}
    {textAnswer && <div className="writing">
      <label htmlFor="sample">{task.kind === 'dictation' ? 'Почуте речення англійською' : 'Відповідь англійською'}</label>
      <textarea id="sample" lang="en" rows={task.kind === 'dictation' ? 3 : 7} maxLength={task.kind === 'dictation' ? 300 : 2000}
        spellCheck={false} autoComplete="off" autoCorrect="off" value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} />
      {task.kind === 'writing' && <span className="form-note">Слів: {words}. Не додавайте особисті дані.</span>}
    </div>}
    {task.kind === 'speaking' && <Recorder stream={stream} blocked={blocked || busy} onValue={setVoice} />}
    <div className="actions">
      <button className="primary" data-testid="submit-answer" disabled={busy || blocked || answer === null}>
        {busy ? 'Обробляємо…' : last ? 'Отримати результат' : 'Далі'}
      </button>
      {busy && last && <span role="status">Розпізнаємо записи й оцінюємо відповіді. Це може тривати кілька хвилин.</span>}
    </div>
  </form>
}

function Report({ result, reset }: { result: Result; reset: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  return <section className="report content-transition">
    <p className="section-label">Результат тесту</p>
    <div className="result-lead">
      <strong className="level">{result.level}</strong>
      <div>
        <h1 ref={heading} tabIndex={-1}>Ваш орієнтовний рівень</h1>
        <p>{result.basis === 'ai' ? 'Оцінено чотири навички' : 'Частковий результат за доступними відповідями'}</p>
      </div>
    </div>
    <dl className="score-list">
      {skillList.map(skill => {
        const score = result.skills[skill]
        return <div key={skill}>
          <dt>{skills[skill]}</dt>
          <dd><strong>{score.level ?? 'Без оцінки'}</strong>{score.score !== null && <span>{Math.round(score.score)} зі 100</span>}</dd>
          {score.feedback && <dd className="skill-feedback">{score.feedback}</dd>}
        </div>
      })}
    </dl>
    <div className="feedback"><h2>Що практикувати далі</h2><p>{result.feedback}</p></div>
    <p className="fine">Результат допомагає підібрати курс за шкалою CEFR. У говорінні оцінюються зміст і мовні засоби за розшифровкою. Вимова потребує окремої перевірки.</p>
    <button className="secondary" onClick={reset}>Пройти ще раз</button>
  </section>
}

function Intro({ onContinue }: { onContinue: () => void }) {
  return <div className="content-transition">
    <section className="hero">
      <div className="hero-copy">
        <p className="section-label">Вступний тест Americana</p>
        <h1>Дізнайтеся свій рівень англійської</h1>
        <p className="intro-description">Пройдіть завдання на чотири мовні навички й отримайте орієнтовну оцінку за шкалою CEFR.</p>
        <button className="primary" onClick={onContinue}>Перевірити обладнання</button>
        <p className="requirements">Знадобляться камера й мікрофон</p>
      </div>
      <aside className="exam-brief" aria-labelledby="format-title">
        <div className="brief-meta"><span>16 завдань</span><span>До 35 хвилин</span></div>
        <h2 id="format-title">Що є в тесті</h2>
        <dl>{exerciseFormats.map(([name, description]) => <div key={name}>
          <dt>{name}</dt><dd>{description}</dd>
        </div>)}</dl>
      </aside>
    </section>
  </div>
}

export function Assessment() {
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [setup, setSetup] = useState(false)
  const [consent, setConsent] = useState(false)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('off')
  const [microphoneReady, setMicrophoneReady] = useState(false)
  const [deviceBusy, setDeviceBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [tabAway, setTabAway] = useState(false)
  const [pausedByTab, setPausedByTab] = useState(false)
  const streamRef = useRef<MediaStream | null>(null)
  const deviceGeneration = useRef(0)
  const inFlight = useRef(false)
  const setupHeading = useRef<HTMLHeadingElement>(null)

  const id = attempt?.id
  const complete = Boolean(attempt?.result)
  const ready = Boolean(stream?.active && cameraStatus === 'center' && microphoneReady && !pausedByTab)
  const stop = useCallback(() => {
    ++deviceGeneration.current
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
  }, [])

  useEffect(() => stop, [stop])
  useEffect(() => {
    if (setup && !attempt) setupHeading.current?.focus({ preventScroll: true })
  }, [setup, attempt])
  useEffect(() => {
    if (!id || complete) return
    function check() {
      if (document.hidden) {
        setPausedByTab(true)
        setTabAway(true)
      } else setPausedByTab(false)
    }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [id, complete])

  function resetEquipment() {
    stop()
    setStream(null)
    setCameraStatus('off')
    setMicrophoneReady(false)
    setDeviceBusy(false)
  }

  async function connect() {
    if (!consent || deviceBusy) return
    resetEquipment()
    const request = deviceGeneration.current
    setDeviceBusy(true)
    setError('')
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Потрібен браузер із підтримкою камери й запису звуку. Відкрийте сторінку через HTTPS або localhost.')
      }
      const acquired = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: { ideal: 1 } },
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      })
      if (request !== deviceGeneration.current) {
        acquired.getTracks().forEach(track => track.stop())
        return
      }
      const mic = acquired.getAudioTracks()[0]
      if (!mic || !acquired.getVideoTracks().length) {
        acquired.getTracks().forEach(track => track.stop())
        throw new Error('Потрібні обидва пристрої: камера й мікрофон.')
      }
      const updateMic = () => {
        if (request === deviceGeneration.current) setMicrophoneReady(mic.readyState === 'live' && !mic.muted)
      }
      mic.addEventListener('ended', updateMic)
      mic.addEventListener('mute', updateMic)
      mic.addEventListener('unmute', updateMic)
      streamRef.current = acquired
      setCameraStatus('loading')
      setStream(acquired)
      updateMic()
    } catch (failure) {
      if (request !== deviceGeneration.current) return
      if (failure instanceof DOMException) {
        setError(failure.name === 'NotAllowedError'
          ? 'Доступ до камери або мікрофона відхилено. Дозвольте доступ у налаштуваннях сайту й повторіть.'
          : 'Камера або мікрофон недоступні. Перевірте підключення та закрийте інші програми, які ними користуються.')
      } else setError(failure instanceof Error ? failure.message : 'Не вдалося перевірити обладнання.')
    } finally {
      if (request === deviceGeneration.current) setDeviceBusy(false)
    }
  }

  async function submit(value?: Answer) {
    const tracks = streamRef.current?.getTracks()
    if (inFlight.current || !ready || document.hidden || !tracks?.every(track => track.readyState === 'live' && !track.muted)) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      const next = attempt?.task && value !== undefined
        ? await post('/attempts/' + attempt.id + '/answer/', { taskId: attempt.task.id, value, cameraReady: true })
        : await post('/attempts/', { cameraReady: true })
      if (next.result) resetEquipment()
      setAttempt(next)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не вдалося надіслати відповідь.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  function reset() {
    resetEquipment()
    setAttempt(null)
    setSetup(false)
    setConsent(false)
    setTabAway(false)
    setPausedByTab(false)
    setError('')
  }

  const showWorkspace = setup && !complete
  const deviceCanRetry = !stream || !microphoneReady || cameraStatus === 'failed' || cameraStatus === 'stalled'
  return <main className="shell">
    <header className="header">
      {/* The original Americana mark is served from this test's local assets. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={basePath + '/media/americana-logo.png'} className="brand" alt="Americana English" />
      <span className="header-label">Тест рівня англійської</span>
    </header>
    {!setup && !attempt && <Intro onContinue={() => setSetup(true)} />}
    {attempt?.task && <div className="progress">
      <div><label htmlFor="progress">Завдання {attempt.position} з {attempt.total}</label><Clock expiresAt={attempt.expiresAt} /></div>
      <progress id="progress" value={attempt.position - 1} max={attempt.total} />
    </div>}
    {showWorkspace && <div className="workspace">
      <div className="workspace-main">
        {!attempt && <section className="setup content-transition">
          <p className="section-label">Налаштування</p>
          <h1 ref={setupHeading} tabIndex={-1}>Перевірте камеру й мікрофон</h1>
          <ul className="rules">
            <li>Сідайте так, щоб обличчя було добре освітлене.</li>
            <li>Дивіться на екран, залишайтеся в цій вкладці й відповідайте самостійно.</li>
            <li>Після перевірки з’явиться кнопка початку. Таймер стартує разом із завданнями.</li>
          </ul>
          <label className="consent"><input type="checkbox" checked={consent} disabled={deviceBusy || busy} onChange={event => {
            setConsent(event.target.checked)
            if (!event.target.checked) resetEquipment()
          }} /><span>
            <strong>Погоджуюся на перевірку камери й обробку голосових відповідей</strong>
            <span>Кадри аналізуються у браузері. На сервер надсилаються відповіді, включно з голосовими записами.</span>
          </span></label>
          <div className="actions">
            <button type="button" className="secondary" disabled={!consent || deviceBusy || busy} onClick={connect}>
              {deviceBusy ? 'Підключаємо…' : stream ? 'Повторити перевірку' : 'Увімкнути камеру й мікрофон'}
            </button>
            <button type="button" className="primary" disabled={!ready || !consent || busy || deviceBusy} onClick={() => submit()}>
              {busy ? 'Готуємо тест…' : 'Почати тест'}
            </button>
          </div>
        </section>}
        {attempt?.task && <>
          {(!ready || tabAway) && <div role="status" className="notice">
            {!ready ? 'Відновіть перевірку камери й мікрофона, щоб продовжити.' : 'Ви повернулися до тесту. Залишайтеся на цій вкладці.'}
            {ready && tabAway && <button className="text-button" onClick={() => setTabAway(false)}>Зрозуміло</button>}
          </div>}
          <Question key={attempt.task.id} task={attempt.task} busy={busy} blocked={!ready} stream={stream}
            last={attempt.position === attempt.total} onAnswer={submit} />
        </>}
        {error && <p role="alert" className="error">{error}</p>}
        <button type="button" className="text-button back" disabled={busy} onClick={reset}>{attempt ? 'Завершити спробу' : 'Повернутися до опису'}</button>
      </div>
      <div className="equipment">
        <Camera stream={stream} status={cameraStatus} onStatus={setCameraStatus} />
        <p className="mic-status" data-ready={microphoneReady} data-testid="microphone-status">
          <strong>Мікрофон</strong><span>{microphoneReady ? 'Підключено' : 'Не підключено'}</span>
        </p>
        {attempt && deviceCanRetry && <button className="secondary" disabled={busy || deviceBusy} onClick={connect}>Повторити перевірку</button>}
      </div>
    </div>}
    {attempt?.result && <Report result={attempt.result} reset={reset} />}
    <footer>
      <span>Americana English</span>
      {attempt?.task ? <span>Вступний тест · CEFR</span> : <a className="text-button" href={basePath + '/credits/'}>Джерела матеріалів</a>}
    </footer>
  </main>
}
