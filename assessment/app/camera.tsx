'use client'

import { useEffect, useRef } from 'react'
import type { FaceLandmarker } from '@mediapipe/tasks-vision'
import { classifyAttention, maxSampleGapMs, sustainedGazeMs, type CameraSignal } from './attention'

export type CameraStatus = Exclude<CameraSignal, 'blink'> | 'off' | 'loading' | 'closed' | 'stalled' | 'failed'
export const cameraMessages: Record<CameraStatus, string> = {
  off: 'Камера вимкнена',
  loading: 'Перевіряємо зображення…',
  center: 'Обличчя в кадрі',
  sideways: 'Поверніть погляд до екрана.',
  down: 'Підніміть погляд до екрана.',
  up: 'Опустіть погляд до екрана.',
  closed: 'Розплющте очі й погляньте на екран.',
  missing: 'Розмістіть обличчя в межах кадру.',
  multiple: 'Залиште в кадрі лише одну людину.',
  stalled: 'Відео перервано. Перевірте, чи камера працює.',
  failed: 'Аналіз камери недоступний. Перевірте підключення й повторіть.',
}

function cameraSnapshot(video: HTMLVideoElement) {
  if (!video.videoWidth || !video.videoHeight) return undefined
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight))
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) return undefined
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.65).split(',')[1]
}

export function Camera({ stream, status, allowDown, onStatus, onSample }: {
  stream: MediaStream | null
  status: CameraStatus
  allowDown: boolean
  onStatus: (value: CameraStatus) => void
  onSample: (value: CameraSignal | null, now: number, snapshot?: () => string | undefined) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const video = videoRef.current
    if (!video || !stream) return
    let active = true
    let model: FaceLandmarker | undefined
    let ticker: number | undefined
    let pending: Exclude<CameraSignal, 'blink'> | null = null
    let pendingSince = 0
    let lastFrameTime = -1
    let lastSample = 0
    let blinkSince: number | null = null

    const suspend = () => {
      pending = null
      blinkSince = null
      lastSample = performance.now()
      onSample(null, lastSample)
      onStatus('stalled')
    }

    const track = stream.getVideoTracks()[0]
    track?.addEventListener('ended', suspend)
    track?.addEventListener('mute', suspend)
    const handleVisibility = () => {
      if (document.hidden) suspend()
    }
    document.addEventListener('visibilitychange', handleVisibility)

    async function start() {
      if (!video || !stream) return
      try {
        onStatus('loading')
        video.srcObject = new MediaStream(stream.getVideoTracks())
        await video.play()
        if (!active) return
        const { FilesetResolver, FaceLandmarker } = await import('@mediapipe/tasks-vision')
        const assets = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm',
        )
        if (!active) return
        const loaded = await FaceLandmarker.createFromOptions(assets, {
          baseOptions: {
            modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numFaces: 2,
          outputFaceBlendshapes: true,
        })
        if (!active) {
          loaded.close()
          return
        }
        model = loaded
        lastSample = performance.now()
        ticker = window.setInterval(() => {
          if (!model || document.hidden) return
          const now = performance.now()
          if (track?.muted || track?.readyState !== 'live' || video.readyState < 2 || video.currentTime === lastFrameTime) {
            if (now - lastSample > 1600) suspend()
            return
          }
          if (now - lastSample > maxSampleGapMs) {
            pending = null
            blinkSince = null
          }
          lastSample = now
          lastFrameTime = video.currentTime
          try {
            const signal = classifyAttention(model.detectForVideo(video, now))
            onSample(signal, now, () => cameraSnapshot(video))
            if (signal === 'blink') {
              blinkSince ??= now
              if (now - blinkSince >= sustainedGazeMs) {
                pending = null
                onStatus('closed')
              }
              return
            }
            blinkSince = null
            if (signal !== pending) {
              pending = signal
              pendingSince = now
            }
            const hold = signal === 'center' ? 650 : signal === 'missing' || signal === 'multiple' ? 1100 : sustainedGazeMs
            if (now - pendingSince >= hold) onStatus(signal)
          } catch {
            window.clearInterval(ticker)
            onSample(null, now)
            onStatus('failed')
          }
        }, 220)
      } catch {
        if (active) onStatus('failed')
      }
    }
    void start()
    return () => {
      active = false
      track?.removeEventListener('ended', suspend)
      track?.removeEventListener('mute', suspend)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.clearInterval(ticker)
      video.srcObject = null
      model?.close()
    }
  }, [stream, onStatus, onSample])

  return <aside className="camera" aria-label="Перевірка камери">
    <div className="camera-heading"><strong>Камера</strong><span>Локальний перегляд</span></div>
    <div className="viewfinder">
      {stream
        ? <video ref={videoRef} autoPlay muted playsInline aria-label="Локальний перегляд камери" />
        : <div className="camera-placeholder" aria-hidden="true">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="6" width="12" height="12" rx="2" /><path d="m15 10 5-3v10l-5-3" />
          </svg>
        </div>}
    </div>
    <p data-testid="camera-status" data-status={status} data-ready={status === 'center' || allowDown && status === 'down'} role="status">
      {allowDown && status === 'down' ? 'Погляд униз під час введення' : cameraMessages[status]}
    </p>
  </aside>
}
