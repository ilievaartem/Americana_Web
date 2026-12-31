'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { maxEventPhotos, mediaRetentionDays, reportRetentionDays, type Answer, type Attempt, type InvitationState, type InvitationView, type StartedAttempt } from '../shared/assessment'
import { notCertificate } from '../shared/labels'
import { Camera } from './camera'
import { useDevices, type Devices } from './devices'
import { Frame } from './frame'
import { useObserver } from './observer'
import { Clock, isTyping, Question } from './question'
import { ReportView } from './report-view'
import { basePath, messageOf, request, RequestError } from './request'

const sections = [
  ['Адаптивна частина', 'До 22 завдань: читання, аудіювання, граматика й лексика. Складність змінюється за вашими відповідями.'],
  ['Письмо', 'Опишіть фото й дайте розгорнуту відповідь.'],
  ['Говоріння', 'Опишіть фото, розкажіть про тему та дайте відповідь у розмовній ситуації.'],
]
const closed: Partial<Record<InvitationState, string>> = {
  completed: 'Цей тест уже завершено. Результат надіслано на пошту, якщо ви її вказали.',
  expired: 'Термін дії запрошення минув. Попросіть викладача надіслати нове.',
  revoked: 'Викладач скасував це запрошення. Попросіть нове.',
}
type Session = { token: string; id?: string; key?: string }
const storageKey = 'assessment-session'
const readSession = (): Session | null => {
  try { return JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') } catch { return null }
}
const saveSession = (session: Session) => sessionStorage.setItem(storageKey, JSON.stringify(session))
/** Accepts a whole link or only its secret part. */
const tokenOf = (text: string) => /(?:#invite=|^)([\w-]{32})$/.exec(text.trim())?.[1]

function Entry({ onToken }: { onToken: (token: string) => void }) {
  const [link, setLink] = useState('')
  const [wrong, setWrong] = useState(false)
  function open(event: FormEvent) {
    event.preventDefault()
    const token = tokenOf(link)
    if (token) onToken(token)
    else setWrong(true)
  }
  return <form className="invite-field writing" onSubmit={open}>
    <label htmlFor="invitation">Посилання із запрошення</label>
    <input id="invitation" value={link} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="invitation-help" onChange={event => { setLink(event.target.value); setWrong(false) }} />
    <button className="primary">Відкрити запрошення</button>
    <p id="invitation-help" className="requirements" role={wrong ? 'alert' : undefined}>{wrong ? 'Це не схоже на посилання із запрошення. Скопіюйте його повністю.' : 'Посилання надсилає викладач.'}</p>
  </form>
}

function Welcome({ view, onToken, onContinue }: { view: InvitationView | null; onToken: (token: string) => void; onContinue: () => void }) {
  const shut = view && closed[view.state]
  return <section className="hero content-transition">
    <div className="hero-copy">
      <p className="section-label">Вступний тест Americana</p>
      <h1>Дізнайтеся свій рівень англійської</h1>
      {!view && <><p className="intro-description">Тест підлаштовується під ваші відповіді й показує орієнтовний рівень за шкалою CEFR.</p><Entry onToken={onToken} /></>}
      {shut && <p className="intro-description" role="status" data-testid="invitation-closed">{shut}</p>}
      {view && !shut && <>
        <p className="intro-description">{view.candidate ? `${view.candidate}, в` : 'В'}ас запросив викладач. Тест підлаштовується під ваші відповіді й показує орієнтовний рівень за шкалою CEFR.</p>
        <button className="primary" onClick={onContinue}>{view.state === 'started' ? 'Продовжити тест' : 'Перейти до підготовки'}</button>
        <p className="requirements">{view.settings.camera ? 'Знадобляться камера й мікрофон' : 'Знадобиться мікрофон'}</p>
      </>}
    </div>
    <aside className="exam-brief" aria-labelledby="format-title">
      <div className="brief-meta"><span>До 27 завдань</span><span>Приблизно 45 хвилин</span></div>
      <h2 id="format-title">Що є в тесті</h2>
      <dl>{sections.map(([name, description]) => <div key={name}><dt>{name}</dt><dd>{description}</dd></div>)}</dl>
    </aside>
  </section>
}

function EmailCheck({ token, view, onVerified }: { token: string; view: InvitationView; onVerified: () => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await action() } catch (failure) {
      setError(failure instanceof RequestError && failure.status === 401 ? 'Код неправильний. Перевірте його.' : failure instanceof RequestError && failure.status === 410 ? 'Код застарів. Надішліть новий.' : messageOf(failure))
    } finally { setBusy(false) }
  }
  const send = () => run(async () => { await request('invitation/code', { body: { token, email } }); setSent(true) })
  return <section className="setup content-transition">
    <p className="section-label">Крок 1 з 2</p>
    <h1>Підтвердьте пошту</h1>
    <form className="writing invite-field" onSubmit={event => {
      event.preventDefault()
      void (sent ? run(async () => { await request('invitation/verify', { body: { token, code, email } }); onVerified() }) : send())
    }}>
      {view.needsEmail ? <><label htmlFor="email">Ваша електронна пошта</label>
        <input id="email" type="email" autoComplete="email" required value={email} disabled={sent} onChange={event => setEmail(event.target.value)} /></>
        : <p className="form-note">Надішлемо код на {view.emailHint}.</p>}
      {sent && <><label htmlFor="code">Код із листа</label>
        <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={event => setCode(event.target.value)} /></>}
      <button className="primary" disabled={busy}>{sent ? 'Підтвердити' : 'Надіслати код'}</button>
      {sent && <button type="button" className="text-button" disabled={busy} onClick={send}>Надіслати код ще раз</button>}
      {sent && view.needsEmail && <button type="button" className="text-button" disabled={busy} onClick={() => { setSent(false); setCode('') }}>Змінити пошту</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  </section>
}

type Details = { candidate: string; email: string }
function Setup({ view, devices, busy, error, onStart }: { view: InvitationView; devices: Devices; busy: boolean; error: string; onStart: (details: Details) => void }) {
  const [consent, setConsent] = useState(false)
  const [details, setDetails] = useState<Details>({ candidate: '', email: '' })
  const { camera } = view.settings
  const resuming = view.state === 'started'
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  return <form className="setup content-transition" onSubmit={event => { event.preventDefault(); onStart(details) }}>
    <p className="section-label">Підготовка</p>
    <h1 ref={heading} tabIndex={-1}>{resuming ? 'Поверніться до тесту' : camera ? 'Перевірте камеру й мікрофон' : 'Перевірте мікрофон'}</h1>
    {resuming && <p className="notice">Час тесту не зупинявся. Ви продовжите з того самого завдання.</p>}
    <ul className="rules">
      <li>Кожне завдання має свій час. Коли він закінчиться, відповідь надішлеться сама.</li>
      <li>Повернутися до попереднього завдання не можна. Аудіо можна прослухати тричі.</li>
      <li>Працюйте самостійно, у цій вкладці та на весь екран. Копіювання й вставлення вимкнені.</li>
      <li>Якщо зв’язок перерветься, відкрийте те саме посилання й продовжуйте.</li>
      {view.settings.extraTime > 1 && <li>Викладач додав вам час: усі обмеження помножено на {String(view.settings.extraTime).replace('.', ',')}.</li>}
    </ul>
    {!resuming && !view.candidate && <div className="writing invite-field"><label htmlFor="candidate">Ваше ім’я</label>
      <input id="candidate" required maxLength={100} autoComplete="name" value={details.candidate} onChange={event => setDetails({ ...details, candidate: event.target.value })} /></div>}
    {!resuming && view.needsEmail && <div className="writing invite-field"><label htmlFor="report-email">Пошта для звіту, необов’язково</label>
      <input id="report-email" type="email" autoComplete="email" value={details.email} onChange={event => setDetails({ ...details, email: event.target.value })} /></div>}
    <section className="privacy" aria-labelledby="privacy-title">
      <h2 id="privacy-title">Які дані ми збираємо</h2>
      <ul className="plain-list">
        <li>Ваші відповіді й голосові записи. Їх оцінює програма на сервері школи, а переглядає викладач.</li>
        {camera && <li>Камера працює лише під час тесту. Відео аналізує ваш браузер і нікуди не надсилає. Програма шукає обличчя, напрямок погляду й телефон. Вона не впізнає людей і не оцінює емоції.</li>}
        {camera && <li>Якщо щось триває довше за кілька секунд, викладач отримає час події та маленький знімок. За весь тест буде не більше {maxEventPhotos} знімків.</li>}
        <li>Викладач також побачить виходи з вкладки, вікна чи повного екрана та спроби копіювання.</li>
        <li>Ці спостереження можуть бути хибними. Вони не змінюють оцінку й не є доказом порушення: рішення ухвалює лише людина.</li>
        <li>Записи й знімки видаляються через {mediaRetentionDays} днів, решта через {reportRetentionDays}. Видалити все раніше можна на сторінці звіту.</li>
      </ul>
    </section>
    <label className="consent"><input type="checkbox" checked={consent} disabled={busy} onChange={event => {
      setConsent(event.target.checked)
      if (!event.target.checked) devices.stop()
    }} /><span><strong>{camera ? 'Погоджуюся на використання камери, мікрофона й обробку цих даних' : 'Погоджуюся на використання мікрофона й обробку цих даних'}</strong>
      <span>Без згоди тест не почнеться. Попросіть викладача про інший спосіб, якщо не хочете вмикати {camera ? 'камеру' : 'мікрофон'}.</span></span></label>
    <div className="actions">
      <button type="button" className="secondary" disabled={!consent || devices.connecting || busy} onClick={devices.connect}>
        {devices.connecting ? 'Підключаємо…' : devices.stream ? 'Повторити перевірку' : camera ? 'Увімкнути камеру й мікрофон' : 'Увімкнути мікрофон'}
      </button>
      <button className="primary" disabled={!consent || !devices.ready || busy}>{busy ? 'Готуємо тест…' : resuming ? 'Продовжити тест' : 'Почати тест'}</button>
    </div>
    {(error || devices.error) && <p className="error" role="alert">{error || devices.error}</p>}
  </form>
}

export function Assessment() {
  const [session, setSession] = useState<Session | null>(null)
  const [view, setView] = useState<InvitationView | null>(null)
  const [stage, setStage] = useState<'loading' | 'welcome' | 'setup' | 'test'>('loading')
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [offset, setOffset] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const camera = view?.settings.camera ?? true
  const devices = useDevices(camera)
  const { stop } = devices
  const running = stage === 'test' && attempt?.status === 'active' && attempt.task
  const observer = useObserver({
    attemptId: running ? attempt.id : null, attemptKey: session?.key ?? '', typing: Boolean(running && isTyping(attempt.task!)), camera, cameraStatus: devices.cameraStatus,
  })
  const { clearNotice } = observer

  const accept = useCallback((next: Attempt) => {
    setOffset(next.now - Date.now())
    setAttempt(next)
    setStage('test')
    if (next.status !== 'active') {
      stop()
      if (document.fullscreenElement) void document.exitFullscreen()
    }
  }, [stop])

  const openToken = useCallback(async (token: string) => {
    setError('')
    try {
      const found = await request<InvitationView>('invitation', { body: { token } })
      setSession({ token })
      saveSession({ token })
      setView(found)
    } catch (failure) { setError(messageOf(failure)) }
    setStage('welcome')
  }, [])

  useEffect(() => {
    const fromLink = tokenOf(window.location.hash)
    // The secret leaves the address bar and the history at once.
    if (fromLink) history.replaceState(null, '', window.location.pathname)
    const saved = readSession()
    const token = fromLink ?? saved?.token
    async function restore() {
      if (!token) return setStage('welcome')
      if (saved?.token === token && saved.id && saved.key) {
        try {
          const known = await request<Attempt>('attempts/' + saved.id, { headers: { 'X-Attempt-Key': saved.key } })
          if (known.status !== 'active') {
            setSession(saved)
            return accept(known)
          }
        } catch { /* The key was replaced or the attempt was deleted: ask the invitation. */ }
      }
      await openToken(token)
    }
    void restore()
    // Opening a link in a tab that already shows this page changes only the hash.
    const reopen = () => { if (tokenOf(window.location.hash)) window.location.reload() }
    window.addEventListener('hashchange', reopen)
    return () => window.removeEventListener('hashchange', reopen)
  }, [accept, openToken])

  const grading = attempt?.status === 'grading'
  useEffect(() => {
    if (!grading || !session?.id || !session.key) return
    const { id, key } = session
    const timer = window.setInterval(() => {
      request<Attempt>('attempts/' + id, { headers: { 'X-Attempt-Key': key } }).then(accept).catch(() => undefined)
    }, 3000)
    return () => window.clearInterval(timer)
  }, [grading, session, accept])

  async function start(details: Details) {
    if (!session || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    // Browsers allow fullscreen only as a direct result of the click. Phones may not support it at all.
    await document.documentElement.requestFullscreen?.().catch(() => undefined)
    try {
      const { key, ...started } = await request<StartedAttempt>('attempts', { body: { token: session.token, consent: true, cameraReady: devices.ready, ...details } })
      const next = { token: session.token, id: started.id, key }
      setSession(next)
      saveSession(next)
      accept(started)
    } catch (failure) {
      if (document.fullscreenElement) void document.exitFullscreen()
      setError(messageOf(failure))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const id = attempt?.id
  const taskId = attempt?.task?.id
  const key = session?.key
  const send = useCallback(async (path: string, body: object) => {
    if (inFlight.current || !id || !key) return
    inFlight.current = true
    setBusy(true)
    setError('')
    clearNotice()
    const headers = { 'X-Attempt-Key': key }
    try {
      accept(await request<Attempt>(`attempts/${id}/${path}`, { headers, body }))
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 401) setError('Тест відкрито в іншому вікні. Щоб продовжити тут, відкрийте посилання ще раз.')
      else if (failure instanceof RequestError && [409, 410].includes(failure.status)) await request<Attempt>('attempts/' + id, { headers }).then(accept).catch(again => setError(messageOf(again)))
      else setError(messageOf(failure) + ' Відповідь збережено на екрані.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }, [id, key, accept, clearNotice])
  const answer = useCallback((value: Answer) => void send('answer', { taskId, value }), [send, taskId])

  const waiting = stage === 'setup' && view && view.settings.verifyEmail && !view.verified && view.state === 'pending'
  return <Frame label="Тест рівня англійської" footer={!running && <a className="text-button" href={basePath + '/credits/'}>Джерела матеріалів</a>}>
    {stage === 'loading' && <p className="setup" role="status">Відкриваємо…</p>}
    {stage === 'welcome' && <Welcome view={view} onToken={token => void openToken(token)} onContinue={() => setStage('setup')} />}
    {waiting && session && <div className="workspace"><EmailCheck token={session.token} view={view} onVerified={() => setView({ ...view, verified: true })} /></div>}
    {running && <div className="progress">
      <div><label htmlFor="progress">Завдання {attempt.position}, усього до {attempt.total}</label><Clock until={attempt.expiresAt} offset={offset} label="На весь тест" /></div>
      <progress id="progress" value={attempt.position - 1} max={attempt.total} />
    </div>}
    {(running || stage === 'setup' && view && !waiting) && <div className="workspace">
      <div className="workspace-main">
        {stage === 'setup' && view && <Setup view={view} devices={devices} busy={busy} error={error} onStart={start} />}
        {running && <>
          {observer.cameraLost && <p role="status" className="notice">Камера не працює. Час іде далі. <button type="button" className="text-button" onClick={devices.connect}>Підключити знову</button></p>}
          {!observer.cameraLost && !devices.microphone && <p role="status" className="notice">Мікрофон не працює. <button type="button" className="text-button" onClick={devices.connect}>Підключити знову</button></p>}
          {!observer.fullscreen && <p role="status" className="notice">Ви вийшли з повного екрана. <button type="button" className="text-button" onClick={() => void document.documentElement.requestFullscreen()}>Повернутися</button></p>}
          {observer.notice && <p role="status" className="notice">{observer.notice}</p>}
          <Question key={attempt.task!.id} task={attempt.task!} busy={busy} stream={devices.stream} until={attempt.taskExpiresAt!} offset={offset} onAnswer={answer} />
          {error && <p role="alert" className="error">{error}</p>}
          <button type="button" className="text-button back" disabled={busy} onClick={() => { if (window.confirm('Завершити тест зараз? Оцінимо лише вже надіслані відповіді.')) void send('end', {}) }}>Завершити тест достроково</button>
        </>}
      </div>
      <div className="equipment">
        {camera && <Camera stream={devices.stream} status={devices.cameraStatus} onStatus={devices.setCameraStatus} onFrame={observer.onFrame} />}
        <p className="mic-status" data-ready={devices.microphone} data-testid="microphone-status"><strong>Мікрофон</strong><span>{devices.microphone ? 'Підключено' : 'Не підключено'}</span></p>
      </div>
    </div>}
    {stage === 'welcome' && error && <p role="alert" className="error">{error}</p>}
    {grading && <section className="setup report content-transition" data-testid="grading" role="status">
      <h1>Оцінюємо ваші відповіді</h1>
      <p>Це може тривати кілька хвилин. Сторінку можна закрити: звіт надійде на пошту, якщо ви її вказали.</p>
      <progress aria-label="Оцінювання триває" />
    </section>}
    {stage === 'test' && attempt?.status === 'interrupted' && <section className="setup report" data-testid="interrupted-attempt"><h1>Тест завершено</h1><p>Немає відповідей, які можна оцінити. Для нової спроби попросіть нове запрошення.</p></section>}
    {attempt?.report && <section className="report content-transition"><p className="section-label">Результат тесту</p><h1>Ваш орієнтовний рівень</h1><p className="fine">{notCertificate}</p><ReportView report={attempt.report} /></section>}
  </Frame>
}
