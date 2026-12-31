'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { maxTextChars, type Answer, type Task, type VoiceAnswer } from '../shared/assessment'
import { formatNames, skillNames } from '../shared/labels'
import { Recorder } from './recorder'
import { basePath } from './request'

const maxPlays = 3
export const isTyping = (task: Task) => task.kind === 'writing' || task.kind === 'text' || task.kind === 'gaps'

export function Clock({ until, offset, label, onEnd }: { until: number; offset: number; label: string; onEnd?: () => void }) {
  const [left, setLeft] = useState(() => until - offset - Date.now())
  const ended = useRef(false)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = until - offset - Date.now()
      setLeft(next)
      if (next <= 0 && !ended.current) {
        ended.current = true
        onEnd?.()
      }
    }, 500)
    return () => window.clearInterval(timer)
  }, [until, offset, onEnd])
  const seconds = Math.max(0, Math.ceil(left / 1000))
  return <span className="clock" data-low={seconds <= 15}><span className="clock-label">{label}</span> {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
}

/** A clip can be replayed a fixed number of times, so listening tasks are the same for everyone. */
function Player({ src }: { src: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [plays, setPlays] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  async function play() {
    try {
      setFailed(false)
      setPlaying(true)
      await audio.current?.play()
      setPlays(count => count + 1)
    } catch {
      setPlaying(false)
      setFailed(true)
    }
  }
  return <div className="audio-prompt">
    <audio ref={audio} src={basePath + src} preload="auto" data-testid="task-audio" onEnded={() => setPlaying(false)} />
    <button type="button" className="secondary" disabled={playing || plays >= maxPlays} onClick={play}>{playing ? 'Звучить…' : plays ? 'Прослухати ще раз' : 'Прослухати'}</button>
    <span className="form-note" role="status">{failed ? 'Не вдалося відтворити аудіо. Спробуйте ще раз.' : `Залишилося прослуховувань: ${maxPlays - plays}`}</span>
  </div>
}

function Options({ name, options, value, onChange }: { name: string; options: string[]; value: number | undefined; onChange: (value: number) => void }) {
  return <fieldset className="options">
    <legend className="sr-only">Варіанти відповіді</legend>
    {options.map((option, index) => <label key={index} data-selected={value === index}>
      <input type="radio" name={name} checked={value === index} onChange={() => onChange(index)} />
      <span className="option-letter" aria-hidden="true">{String.fromCharCode(65 + index)}</span><span lang="en">{option}</span>
    </label>)}
  </fieldset>
}

function Parts({ task, value, onChange }: { task: Task; value: number[]; onChange: (value: number[]) => void }) {
  const parts = task.parts!
  const spoken = parts.some(part => part.audioSrc)
  const [step, setStep] = useState(0)
  // A conversation is heard turn by turn. Reading tasks are visible together, so the text can be reread for each.
  return <>{parts.map((part, index) => (!spoken || index === step) && <section className="part" key={index}>
    <h2 lang="en">{index + 1}. {part.prompt}</h2>
    {part.audioSrc && <Player src={part.audioSrc} />}
    <Options name={'part-' + index} options={part.options} value={value[index]} onChange={chosen => onChange(parts.map((_, place) => place === index ? chosen : value[place] ?? -1))} />
    {spoken && step < parts.length - 1 && <button type="button" className="secondary" disabled={(value[index] ?? -1) < 0} onClick={() => setStep(step + 1)}>Наступна репліка</button>}
  </section>)}</>
}

function Tiles({ options, value, onChange }: { options: string[]; value: number[]; onChange: (value: number[]) => void }) {
  const tile = (index: number, action: string, next: number[]) => <button type="button" className="tile" lang="en" key={index}
    aria-label={`${options[index]}, ${action}`} onClick={() => onChange(next)}>{options[index]}</button>
  return <div className="tiles">
    <div className="tile-row" role="group" aria-label="Ваше речення" data-testid="sentence">
      {value.length ? value.map(index => tile(index, 'прибрати', value.filter(other => other !== index))) : <span className="form-note">Натискайте слова в потрібному порядку</span>}
    </div>
    <div className="tile-row" role="group" aria-label="Доступні слова">{options.map((_, index) => !value.includes(index) && tile(index, 'додати', [...value, index]))}</div>
  </div>
}

function Gaps({ task, value, onChange }: { task: Task; value: string[]; onChange: (value: string[]) => void }) {
  const blanks = task.blanks!
  return <p className="passage gaps" lang="en">{task.segments!.map((segment, index) => <span key={index}>
    {segment}{blanks[index] && <span className="gap">{blanks[index].start}<input value={value[index] ?? ''} maxLength={blanks[index].missing}
      style={{ width: blanks[index].missing + 1.2 + 'ch' }} placeholder={'_'.repeat(blanks[index].missing)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
      aria-label={`Пропуск ${index + 1}: ${blanks[index].start || 'слово'}, не вистачає літер: ${blanks[index].missing}`}
      onChange={event => onChange(blanks.map((_, place) => place === index ? event.target.value : value[place] ?? ''))} /></span>}
  </span>)}</p>
}

const draftKey = (id: string) => 'assessment-draft:' + id

export function Question({ task, busy, stream, until, offset, onAnswer }: {
  task: Task
  busy: boolean
  stream: MediaStream | null
  until: number
  offset: number
  onAnswer: (value: Answer) => void
}) {
  const [choice, setChoice] = useState<number>()
  const [numbers, setNumbers] = useState<number[]>([])
  const [words, setWords] = useState<string[]>([])
  const [text, setText] = useState(() => sessionStorage.getItem(draftKey(task.id)) ?? '')
  const [voice, setVoice] = useState<VoiceAnswer | null>(null)
  const [closing, setClosing] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  // Before paint, so the focus never leaves a field the student has already clicked.
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])

  let answer: Answer = null
  let complete = false
  switch (task.kind) {
    case 'choice': answer = choice ?? null; complete = choice !== undefined; break
    case 'multipart': answer = numbers.length ? numbers : null; complete = numbers.length > 0 && numbers.every(value => value >= 0); break
    case 'words': answer = numbers.length ? numbers : null; complete = numbers.length > 0; break
    case 'order': answer = numbers.length ? numbers : null; complete = numbers.length === task.options!.length; break
    case 'gaps': complete = words.some(word => word.trim()); answer = complete ? words : null; break
    case 'speaking': answer = voice; complete = voice !== null; break
    default: answer = text.trim() || null; complete = answer !== null
  }
  const latest = useRef(answer)
  useEffect(() => { latest.current = answer })

  const send = useCallback((value: Answer) => {
    sessionStorage.removeItem(draftKey(task.id))
    onAnswer(value)
  }, [onAnswer, task.id])
  const timeUp = useCallback(() => send(latest.current), [send])
  // A recording has to be closed slightly early to be part of the answer sent at zero.
  const beforeEnd = useCallback(() => setClosing(true), [])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!busy && complete) send(answer)
  }
  const long = task.kind === 'writing'
  const count = text.trim().split(/\s+/).filter(Boolean).length

  return <form className="question content-transition" data-format={task.format} data-task={task.id} onSubmit={submit}>
    <div className="question-top">
      <p className="section-label">{skillNames[task.skill]} · {formatNames[task.format]}</p>
      <Clock until={until} offset={offset} label="На це завдання" onEnd={timeUp} />
      {task.kind === 'speaking' && <span hidden><Clock until={until - 4000} offset={offset} label="" onEnd={beforeEnd} /></span>}
    </div>
    <h1 ref={heading} tabIndex={-1} lang="en">{task.prompt}</h1>
    {task.guidance && <p className="form-note">{task.guidance}</p>}
    {task.passage && <p className="passage" lang="en">{task.passage}</p>}
    {/* A local static image: the optimizer would add nothing. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {task.imageSrc && <img className="task-image" data-testid="task-image" src={basePath + task.imageSrc} alt={task.imageAlt ?? 'Фото для завдання'} />}
    {task.audioSrc && <Player src={task.audioSrc} />}
    <fieldset className="plain" disabled={busy}>
      <legend className="sr-only">Ваша відповідь</legend>
      {task.kind === 'choice' && <Options name="answer" options={task.options!} value={choice} onChange={setChoice} />}
      {task.kind === 'multipart' && <Parts task={task} value={numbers} onChange={setNumbers} />}
      {task.kind === 'words' && <div className="word-grid">{task.options!.map((word, index) => <label key={index} data-selected={numbers.includes(index)}>
        <input type="checkbox" checked={numbers.includes(index)} onChange={() => setNumbers(numbers.includes(index) ? numbers.filter(other => other !== index) : [...numbers, index])} /><span lang="en">{word}</span>
      </label>)}</div>}
      {task.kind === 'order' && <Tiles options={task.options!} value={numbers} onChange={setNumbers} />}
      {task.kind === 'gaps' && <Gaps task={task} value={words} onChange={setWords} />}
      {(long || task.kind === 'text') && <div className="writing">
        <label htmlFor="sample">{task.format === 'dictation' ? 'Почуте речення' : task.format === 'correction' ? 'Виправлене речення' : 'Відповідь англійською'}</label>
        <textarea id="sample" lang="en" rows={long ? 8 : 3} maxLength={long ? maxTextChars : 300} spellCheck={false} autoComplete="off" autoCorrect="off" value={text}
          onChange={event => { setText(event.target.value); sessionStorage.setItem(draftKey(task.id), event.target.value) }} />
        {long && <span className="form-note">Слів: {count}. Не додавайте особисті дані.</span>}
      </div>}
      {task.kind === 'speaking' && <Recorder stream={stream} blocked={busy} finish={closing} onValue={setVoice} />}
    </fieldset>
    <div className="actions">
      <button className="primary" data-testid="submit-answer" disabled={busy || !complete}>{busy ? 'Надсилаємо…' : 'Далі'}</button>
      <button type="button" className="text-button" disabled={busy} onClick={() => send(null)}>Пропустити завдання</button>
    </div>
  </form>
}
