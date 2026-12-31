'use client'

import { useEffect, useRef } from 'react'
import type { FaceLandmarker, ObjectDetector } from '@mediapipe/tasks-vision'
import { classifyFace, type CameraSignal } from './monitor'
import { basePath } from './request'

export type CameraStatus = Exclude<CameraSignal, 'blink'> | 'off' | 'loading' | 'stalled' | 'failed'
export type FrameHandler = (signal: CameraSignal, phoneScore: number, now: number, snapshot: () => string | undefined) => void
const cameraMessages: Record<CameraStatus, string> = {
  off: 'Камера вимкнена', loading: 'Перевіряємо зображення…', center: 'Обличчя в кадрі',
  sideways: 'Погляд убік', down: 'Погляд униз', up: 'Погляд угору',
  missing: 'Обличчя не видно. Сядьте ближче до центру кадру.', multiple: 'У кадрі кілька людей.',
  stalled: 'Відео перервано. Перевірте камеру.', failed: 'Не вдалося запустити перевірку камери. Повторіть спробу.',
}
const intervalMs = 220

function snapshotOf(video: HTMLVideoElement) {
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

/** Runs both detectors in the browser. Frames leave it only as the small snapshot attached to an event. */
export function Camera({ stream, status, onStatus, onFrame }: {
  stream: MediaStream | null
  status: CameraStatus
  onStatus: (value: CameraStatus) => void
  onFrame: FrameHandler
}) {
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const video = videoRef.current
    if (!video || !stream) return
    let active = true
    let faces: FaceLandmarker | undefined
    let objects: ObjectDetector | undefined
    let ticker: number | undefined
    let pending: CameraStatus = 'loading'
    let pendingSince = 0
    let lastFrame = -1
    let lastSample = performance.now()
    let turn = 0
    let phoneScore = 0
    const track = stream.getVideoTracks()[0]
    const stalled = () => { pending = 'stalled'; onStatus('stalled') }
    track?.addEventListener('ended', stalled)
    track?.addEventListener('mute', stalled)

    function tick() {
      if (!video || !faces || document.hidden) return
      const now = performance.now()
      if (track?.muted || track?.readyState !== 'live' || video.readyState < 2 || video.currentTime === lastFrame) {
        if (now - lastSample > 2000) stalled()
        return
      }
      lastSample = now
      lastFrame = video.currentTime
      try {
        const signal = classifyFace(faces.detectForVideo(video, now))
        turn += 1
        // Object detection is heavier, so it runs on every third frame and its answer is reused in between.
        if (objects && turn % 3 === 0) {
          phoneScore = Math.max(0, ...objects.detectForVideo(video, now).detections.flatMap(found => found.categories.map(category => category.score)))
        }
        onFrame(signal, phoneScore, now, () => snapshotOf(video))
        if (signal === 'blink') return
        if (signal !== pending) {
          pending = signal
          pendingSince = now
        }
        if (now - pendingSince >= (signal === 'center' ? 600 : 1500)) onStatus(signal)
      } catch {
        window.clearInterval(ticker)
        onStatus('failed')
      }
    }

    async function start() {
      if (!video || !stream) return
      try {
        onStatus('loading')
        video.srcObject = new MediaStream(stream.getVideoTracks())
        await video.play()
        const { FilesetResolver, FaceLandmarker, ObjectDetector } = await import('@mediapipe/tasks-vision')
        const root = basePath + '/mediapipe/'
        const assets = await FilesetResolver.forVisionTasks(root + 'wasm')
        const loadedFaces = await FaceLandmarker.createFromOptions(assets, {
          baseOptions: { modelAssetPath: root + 'face_landmarker.task', delegate: 'CPU' },
          runningMode: 'VIDEO', numFaces: 2, outputFaceBlendshapes: true,
        })
        if (!active) return loadedFaces.close()
        faces = loadedFaces
        ticker = window.setInterval(tick, intervalMs)
        const loadedObjects = await ObjectDetector.createFromOptions(assets, {
          baseOptions: { modelAssetPath: root + 'efficientdet_lite0.tflite', delegate: 'CPU' },
          runningMode: 'VIDEO', scoreThreshold: 0.5, categoryAllowlist: ['cell phone'],
        }).catch(() => undefined)
        if (active) objects = loadedObjects
        else loadedObjects?.close()
      } catch { if (active) onStatus('failed') }
    }
    void start()
    return () => {
      active = false
      track?.removeEventListener('ended', stalled)
      track?.removeEventListener('mute', stalled)
      window.clearInterval(ticker)
      video.srcObject = null
      faces?.close()
      objects?.close()
    }
  }, [stream, onStatus, onFrame])

  return <aside className="camera" aria-label="Перевірка камери">
    <div className="camera-heading"><strong>Камера</strong><span>Обробка на вашому пристрої</span></div>
    <div className="viewfinder">
      {stream
        ? <video ref={videoRef} autoPlay muted playsInline aria-label="Локальний перегляд камери" />
        : <div className="camera-placeholder" aria-hidden="true">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="6" width="12" height="12" rx="2" /><path d="m15 10 5-3v10l-5-3" />
          </svg>
        </div>}
    </div>
    <p data-testid="camera-status" data-status={status} data-ready={status === 'center'} role="status">{cameraMessages[status]}</p>
  </aside>
}
