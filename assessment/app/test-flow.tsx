'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { clipboardActions, gazeDirections, maxGazePhotos, reviewRetentionDays, type Answer, type Attempt, type ExitReason, type Result, type Task, type VoiceAnswer } from '../shared/assessment'
import { createAttentionTracker, type CameraSignal } from './attention'
import { Camera, type CameraStatus } from './camera'
import { Recorder } from './recorder'

const basePath = '/english-assessment'
const skills = { reading: 'Читання', listening: 'Аудіювання', writing: 'Письмо', speaking: 'Говоріння' } as const
const skillList = Object.keys(skills) as (keyof typeof skills)[]
const exerciseLabels = {
  'odd-word': 'Зайве слово',
  'word-in-context': 'Слово в контексті',
  'real-word': 'Розпізнавання слів',
  'photo-description': 'Опис фото',
} as const
const exerciseFormats = [
  ['Читання', 'Знайдіть зайве слово, доповніть речення та дайте відповіді за текстом.'],
  ['Аудіювання', 'Прослухайте уривки та запишіть почуте.'],
  ['Письмо', 'Напишіть коротке повідомлення, висловіть думку й опишіть фото.'],
  ['Говоріння', 'Опишіть фото й запишіть відповідь на запитання.'],
]
const directions = { sideways: 'Вбік', down: 'Униз', up: 'Угору' }
const episodePlural = new Intl.PluralRules('uk')
const episodeForms: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'епізод', few: 'епізоди' }

function isTypedTask(task: Task) {
  return task.kind === 'writing' || task.kind === 'dictation'
}

function durationLabel(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000)
  if (milliseconds > 0 && seconds === 0) return 'менше ніж 1 с'
  if (seconds < 60) return seconds + ' с'
  return Math.floor(seconds / 60) + ' хв ' + seconds % 60 + ' с'
}

async function post(path: string, data: object): Promise<Attempt> {
  const response = await fetch(basePath + '/api' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (response.status === 401) throw new Error('Код недійсний, прострочений або вже використаний.')
  if (response.status === 410) throw new Error('Цю спробу завершено. Для нової потрібен новий код.')
  if (response.status === 409) throw new Error('Відповідь ще обробляється. Спробуйте повторити за кілька секунд.')
  if (response.status === 413) throw new Error('Запис завеликий. Запишіть коротшу відповідь.')
  if (response.status === 400) throw new Error('Відповідь не прийнято. Перевірте дані або спробуйте перезаписати голос.')
  if (!response.ok) throw new Error('Сервіс тимчасово недоступний. Спробуйте ще раз.')
  return response.json()
}

function sendExamEvent(id: string, route: 'interrupt' | 'events', body: object) {
  void fetch(basePath + '/api/attempts/' + id + '/' + route + '/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: route === 'interrupt',
  }).catch(() => undefined)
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
  const textAnswer = isTypedTask(task)
  const answer = task.kind === 'choice' ? choice : task.kind === 'speaking' ? voice : draft.trim() || null

  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!busy && !blocked && answer !== null) onAnswer(answer)
  }

  return <form className="question content-transition" data-format={task.format} onSubmit={submit}>
    <p className="section-label">{skills[task.skill]}{task.format && ' · ' + exerciseLabels[task.format]}</p>
    <h1 ref={heading} tabIndex={-1} lang="en">{task.prompt}</h1>
    {task.guidance && <p className="form-note">{task.guidance}</p>}
    {task.passage && <p className="passage" lang="en">{task.passage}</p>}
    {task.imageSrc && (
      // The image is a local assessment prompt with no network dependency.
      // eslint-disable-next-line @next/next/no-img-element
      <img className="task-image" data-testid="task-image" src={basePath + task.imageSrc} alt={task.imageAlt ?? 'Фото для завдання'} />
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
    <section className="feedback" aria-labelledby="analysis-heading" data-testid="analysis-report">
      <h2 id="analysis-heading">Аналіз відповідей</h2>
      {result.analysis ? <dl className="analysis-list">
        <div><dt>Що вдалося</dt><dd>{result.analysis.strengths}</dd></div>
        <div><dt>Над чим попрацювати</dt><dd>{result.analysis.priority}</dd></div>
        <div><dt>Вправа для практики</dt><dd>{result.analysis.practice}</dd></div>
      </dl> : <p>{result.feedback}</p>}
    </section>
    <AttentionDetails attention={result.attention} />
    <p className="fine">Результат допомагає підібрати курс за шкалою CEFR. У говорінні оцінюються зміст і мовні засоби за розшифровкою. Вимова потребує окремої перевірки.</p>
    <button className="secondary" onClick={reset}>Пройти ще раз</button>
  </section>
}

function AttentionDetails({ attention }: { attention: Result['attention'] }) {
  return <section className="attention-report" aria-labelledby="attention-heading" data-testid="attention-report">
    <h2 id="attention-heading">Спостереження за поглядом</h2>
    {attention ? <>
      <p className="fine">
        Час спостереження {durationLabel(attention.observedMs)} · Завдань {attention.tasksObserved}
      </p>
      <dl className="attention-list">
        {gazeDirections.map(direction => {
          const { count, durationMs } = attention[direction]
          const episodes = episodeForms[episodePlural.select(count)] ?? 'епізодів'
          return <div key={direction} data-testid={'attention-' + direction}>
            <dt>{directions[direction]}</dt>
            <dd><strong>{count} {episodes}</strong><span>{durationLabel(durationMs)}</span></dd>
          </div>
        })}
      </dl>
    </> : <p className="fine">Бракує даних камери для підсумку.</p>}
    <p className="fine">Підраховано епізоди від 1,9 с поза завданнями з введенням тексту. Напрямок приблизний і залежить від освітлення та кута камери. Рівень визначається за мовними відповідями.</p>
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
        <div className="brief-meta"><span>20 завдань</span><span>До 35 хвилин</span></div>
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
  const [code, setCode] = useState('')
  const [consent, setConsent] = useState(false)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('off')
  const [microphoneReady, setMicrophoneReady] = useState(false)
  const [deviceBusy, setDeviceBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [exitReason, setExitReason] = useState<ExitReason | null>(null)
  const [clipboardBlocked, setClipboardBlocked] = useState(false)
  const streamRef = useRef<MediaStream | null>(null)
  const deviceGeneration = useRef(0)
  const inFlight = useRef(false)
  const active = useRef<{ id: string; taskId: string } | null>(null)
  const pendingExit = useRef<ExitReason | null>(null)
  const photoCount = useRef(0)
  const attentionTracker = useRef<ReturnType<typeof createAttentionTracker> | null>(null)
  const setupHeading = useRef<HTMLHeadingElement>(null)

  const complete = Boolean(attempt?.result)
  const allowDown = attempt?.task ? isTypedTask(attempt.task) : false
  const gazeReady = cameraStatus === 'center' || allowDown && cameraStatus === 'down'
  const ready = Boolean(stream?.active && gazeReady && microphoneReady && !exitReason)
  const sampleAttention = useCallback((signal: CameraSignal | null, now: number, snapshot?: () => string | undefined) => {
    const current = active.current
    if (signal === null || inFlight.current || !current) {
      attentionTracker.current?.interrupt()
      return
    }
    const direction = attentionTracker.current?.sample(signal, now)
    if (!direction) return
    let photo: string | undefined
    if (photoCount.current < maxGazePhotos) {
      try { photo = snapshot?.() } catch { /* The event remains usable without the frame. */ }
      if (photo) photoCount.current += 1
    }
    sendExamEvent(current.id, 'events', { taskId: current.taskId, kind: 'gaze', detail: direction, photo })
  }, [])
  const stop = useCallback(() => {
    ++deviceGeneration.current
    attentionTracker.current?.interrupt()
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
  }, [])

  useEffect(() => stop, [stop])
  useEffect(() => {
    if (setup && !attempt) setupHeading.current?.focus({ preventScroll: true })
  }, [setup, attempt])
  const interrupt = useCallback((reason: ExitReason) => {
    const current = active.current
    if (!current && !inFlight.current) return
    if (pendingExit.current) return
    pendingExit.current = reason
    active.current = null
    if (current) sendExamEvent(current.id, 'interrupt', { reason })
    stop()
    setStream(null)
    setCameraStatus('off')
    setMicrophoneReady(false)
    setExitReason(reason)
  }, [stop])
  useEffect(() => {
    const visibility = () => { if (document.hidden) interrupt('tab-hidden') }
    const pageExit = () => interrupt('page-left')
    const clipboard = (event: Event) => {
      const current = active.current
      if (!current) return
      event.preventDefault()
      setClipboardBlocked(true)
      sendExamEvent(current.id, 'events', { taskId: current.taskId, kind: 'clipboard', detail: event.type })
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', pageExit)
    for (const action of clipboardActions) document.addEventListener(action, clipboard, true)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', pageExit)
      for (const action of clipboardActions) document.removeEventListener(action, clipboard, true)
    }
  }, [interrupt])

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
      const observation = attentionTracker.current?.snapshot()
      attentionTracker.current?.interrupt()
      const next = attempt?.task && value !== undefined
        ? await post('/attempts/' + attempt.id + '/answer/', {
          taskId: attempt.task.id, value, cameraReady: true,
          attention: observation?.observedMs ? observation : undefined,
        })
        : await post('/attempts/', { cameraReady: true, consent, code })
      if (pendingExit.current) {
        if (next.task) sendExamEvent(next.id, 'interrupt', { reason: pendingExit.current })
        return
      }
      active.current = next.task ? { id: next.id, taskId: next.task.id } : null
      attentionTracker.current = next.task && !isTypedTask(next.task) ? createAttentionTracker() : null
      setClipboardBlocked(false)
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
    active.current = null
    pendingExit.current = null
    photoCount.current = 0
    attentionTracker.current = null
    setAttempt(null)
    setSetup(false)
    setConsent(false)
    setCode('')
    setExitReason(null)
    setClipboardBlocked(false)
    setError('')
  }

  const showWorkspace = setup && !complete && !exitReason
  const deviceCanRetry = !stream || !microphoneReady || cameraStatus === 'failed' || cameraStatus === 'stalled'
  return <main className="shell">
    <header className="header">
      {/* The original Americana mark is served from this test's local assets. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={basePath + '/media/americana-logo.png'} className="brand" alt="Americana English" />
      <span className="header-label">Тест рівня англійської</span>
    </header>
    {!setup && !attempt && <Intro onContinue={() => setSetup(true)} />}
    {attempt?.task && !exitReason && <div className="progress">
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
            <li>Залишайтеся в цій вкладці й відповідайте самостійно. Під час набору тексту можна дивитися на клавіатуру.</li>
            <li>Вихід із вкладки завершує спробу. Копіювання та вставлення під час тесту заблоковані.</li>
            <li>Після перевірки з’явиться кнопка початку. Таймер стартує разом із завданнями.</li>
          </ul>
          <div className="writing invite-field">
            <label htmlFor="invitation">Іменний код запрошення</label>
            <input id="invitation" type="text" value={code} onChange={event => setCode(event.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={24} />
          </div>
          <label className="consent"><input type="checkbox" checked={consent} disabled={deviceBusy || busy} onChange={event => {
            setConsent(event.target.checked)
            if (!event.target.checked) resetEquipment()
          }} /><span>
            <strong>Погоджуюся на перевірку камери й обробку відповідей</strong>
            <span>Для перегляду викладачем зберігаються відповіді, голосові записи, події та до {maxGazePhotos} знімків при тривалих відведеннях погляду. Записи зберігаються до {reviewRetentionDays} днів. Безперервне відео не записується.</span>
          </span></label>
          <div className="actions">
            <button type="button" className="secondary" disabled={!consent || deviceBusy || busy} onClick={connect}>
              {deviceBusy ? 'Підключаємо…' : stream ? 'Повторити перевірку' : 'Увімкнути камеру й мікрофон'}
            </button>
            <button type="button" className="primary" disabled={!ready || !consent || code.trim().length !== 24 || busy || deviceBusy} onClick={() => submit()}>
              {busy ? 'Готуємо тест…' : 'Почати тест'}
            </button>
          </div>
        </section>}
        {attempt?.task && <>
          {!ready && <div role="status" className="notice">Відновіть перевірку камери й мікрофона, щоб продовжити.</div>}
          {clipboardBlocked && <p role="status" className="notice">Копіювання та вставлення під час тесту заблоковані.</p>}
          <Question key={attempt.task.id} task={attempt.task} busy={busy} blocked={!ready} stream={stream}
            last={attempt.position === attempt.total} onAnswer={submit} />
        </>}
        {error && <p role="alert" className="error">{error}</p>}
        <button type="button" className="text-button back" disabled={busy} onClick={attempt ? () => interrupt('candidate-ended') : reset}>{attempt ? 'Завершити спробу' : 'Повернутися до опису'}</button>
      </div>
      <div className="equipment">
        <Camera stream={stream} status={cameraStatus} allowDown={allowDown} onStatus={setCameraStatus} onSample={sampleAttention} />
        <p className="mic-status" data-ready={microphoneReady} data-testid="microphone-status">
          <strong>Мікрофон</strong><span>{microphoneReady ? 'Підключено' : 'Не підключено'}</span>
        </p>
        {attempt && deviceCanRetry && <button className="secondary" disabled={busy || deviceBusy} onClick={connect}>Повторити перевірку</button>}
      </div>
    </div>}
    {exitReason && <section className="setup content-transition" data-testid="interrupted-attempt">
      <h1>Спробу завершено</h1>
      <p>{exitReason === 'tab-hidden' ? 'Ви залишили вкладку тесту.' : exitReason === 'page-left' ? 'Ви залишили сторінку тесту.' : 'Ви завершили спробу достроково.'} Для повторного проходження потрібен новий код.</p>
      <button className="secondary" onClick={reset}>Повернутися до опису</button>
    </section>}
    {attempt?.result && <Report result={attempt.result} reset={reset} />}
    <footer>
      <span>Americana English</span>
      {attempt?.task ? <span>Вступний тест · CEFR</span> : <a className="text-button" href={basePath + '/credits/'}>Джерела матеріалів</a>}
    </footer>
  </main>
}
