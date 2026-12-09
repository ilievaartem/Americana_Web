'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { maxVoiceBytes, type VoiceAnswer } from '../shared/assessment'

const LIMIT = 60
const formats = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']

function encodeAudio(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

export function Recorder({ stream, blocked, onValue }: {
  stream: MediaStream | null
  blocked: boolean
  onValue: (value: VoiceAnswer | null) => void
}) {
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [preview, setPreview] = useState('')
  const [message, setMessage] = useState('')
  const recorder = useRef<MediaRecorder | null>(null)
  const timeout = useRef<number | undefined>(undefined)
  const ticker = useRef<number | undefined>(undefined)
  const previewRef = useRef('')
  const generation = useRef(0)

  const clearTimers = useCallback(() => {
    window.clearTimeout(timeout.current)
    window.clearInterval(ticker.current)
  }, [])

  const discard = useCallback(() => {
    generation.current += 1
    clearTimers()
    if (recorder.current?.state === 'recording') recorder.current.stop()
    if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    previewRef.current = ''
  }, [clearTimers])

  useEffect(() => discard, [discard])
  useEffect(() => {
    if (!blocked || recorder.current?.state !== 'recording') return
    discard()
    setRecording(false)
    setMessage('Запис перервано. Відновіть перевірку камери й запишіть відповідь заново.')
  }, [blocked, discard])

  function start() {
    const audioTracks = stream?.getAudioTracks().filter(track => track.readyState === 'live')
    if (!audioTracks?.length || blocked || typeof MediaRecorder === 'undefined') {
      setMessage('Підключіть мікрофон, щоб записати відповідь.')
      return
    }
    discard()
    setPreview('')
    setMessage('')
    setSeconds(0)
    onValue(null)
    const currentGeneration = generation.current
    const chunks: Blob[] = []
    let bytes = 0
    let oversized = false
    try {
      const format = formats.find(value => MediaRecorder.isTypeSupported(value))
      const media = new MediaRecorder(new MediaStream(audioTracks), {
        audioBitsPerSecond: 32_000,
        ...(format ? { mimeType: format } : {}),
      })
      recorder.current = media
      media.ondataavailable = event => {
        if (generation.current !== currentGeneration || !event.data.size) return
        bytes += event.data.size
        if (bytes > maxVoiceBytes) {
          oversized = true
          if (media.state === 'recording') media.stop()
        } else chunks.push(event.data)
      }
      media.onerror = () => {
        if (generation.current !== currentGeneration) return
        discard()
        setRecording(false)
        setMessage('Мікрофон перервав запис. Спробуйте ще раз.')
      }
      media.onstop = async () => {
        if (generation.current !== currentGeneration) return
        clearTimers()
        setRecording(false)
        if (!bytes || oversized) {
          setMessage(oversized ? 'Запис завеликий. Спробуйте записати коротшу відповідь.' : 'Запис порожній. Спробуйте ще раз.')
          return
        }
        try {
          const mimeType = media.mimeType || chunks[0]?.type
          if (!mimeType) throw new Error('Unsupported recording type')
          const clip = new Blob(chunks, { type: mimeType })
          const audioBase64 = await encodeAudio(clip)
          if (generation.current !== currentGeneration) return
          const url = URL.createObjectURL(clip)
          previewRef.current = url
          setPreview(url)
          onValue({ audioBase64, mimeType })
        } catch {
          if (generation.current === currentGeneration) setMessage('Не вдалося підготувати запис. Спробуйте ще раз.')
        }
      }
      media.start(250)
      setRecording(true)
      const started = Date.now()
      ticker.current = window.setInterval(() => setSeconds(Math.min(LIMIT, Math.floor((Date.now() - started) / 1000))), 250)
      timeout.current = window.setTimeout(() => {
        if (media.state === 'recording') media.stop()
      }, LIMIT * 1000)
    } catch {
      setMessage('Браузер не підтримує запис із цього мікрофона.')
    }
  }

  return <section className="recorder" aria-label="Запис відповіді">
    <div className="recorder-line">
      {recording
        ? <button type="button" className="record-button is-recording" onClick={() => recorder.current?.stop()}>Зупинити запис</button>
        : <button type="button" className="record-button" disabled={blocked} onClick={start}>{preview ? 'Перезаписати' : 'Почати запис'}</button>}
      <span className="record-time">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} / 1:00</span>
    </div>
    {preview && <audio src={preview} controls preload="metadata" aria-label="Ваш голосовий запис" />}
    {message && <p className="form-note" role="status">{message}</p>}
  </section>
}
