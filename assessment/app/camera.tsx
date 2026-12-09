'use client'

import { useEffect, useRef, useState } from 'react'
import type { Category, FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision'

type Signal = 'center' | 'away' | 'missing' | 'multiple'
const messages: Record<Signal, string> = {
  center: 'Обличчя в кадрі',
  away: 'Поверніть погляд до екрана.',
  missing: 'Розмістіть обличчя в межах кадру.',
  multiple: 'Залиште в кадрі лише одну людину.',
}

function attention(result: FaceLandmarkerResult): Signal {
  if (!result.faceLandmarks.length) return 'missing'
  if (result.faceLandmarks.length > 1) return 'multiple'
  const [face] = result.faceLandmarks
  const categories = result.faceBlendshapes[0]?.categories ?? []
  const score = (name: string) => categories.find((category: Category) => category.categoryName === name)?.score ?? 0
  if (score('eyeBlinkLeft') > 0.6 || score('eyeBlinkRight') > 0.6) return 'center'
  const sideways = Math.max(
    Math.min(score('eyeLookInLeft'), score('eyeLookOutRight')),
    Math.min(score('eyeLookInRight'), score('eyeLookOutLeft')),
  )
  const vertical = Math.max(
    Math.min(score('eyeLookUpLeft'), score('eyeLookUpRight')),
    Math.min(score('eyeLookDownLeft'), score('eyeLookDownRight')),
  )
  const eyeSpan = Math.abs(face[33].x - face[263].x)
  const noseOffset = Math.abs(face[1].x - (face[33].x + face[263].x) / 2)
  return sideways > 0.52 || vertical > 0.65 || (eyeSpan > 0.04 && noseOffset / eyeSpan > 0.32) ? 'away' : 'center'
}

export function Camera({ enabled, onDisable }: { enabled: boolean; onDisable: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [message, setMessage] = useState('Увімкнення камери…')
  const [warning, setWarning] = useState(false)

  useEffect(() => {
    if (!enabled) return
    const video = videoRef.current
    if (!video) return
    let active = true
    let model: FaceLandmarker | undefined
    let stream: MediaStream | undefined
    let ticker: number | undefined
    let pending: Signal = 'center'
    let pendingSince = 0

    const stop = () => {
      window.clearInterval(ticker)
      stream?.getTracks().forEach(track => track.stop())
      video.srcObject = null
      model?.close()
      model = undefined
    }

    const start = async () => {
      try {
        setWarning(false)
        setMessage('Увімкнення камери…')
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera unavailable')
        const acquired = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } })
        if (!active) {
          acquired.getTracks().forEach(track => track.stop())
          return
        }
        stream = acquired
        for (const track of acquired.getVideoTracks()) {
          track.addEventListener('ended', () => {
            if (!active) return
            stop()
            setWarning(true)
            setMessage('Камера від’єднана. Тест можна продовжити.')
          }, { once: true })
        }
        video.srcObject = stream
        await video.play()
        if (!active || !stream.active) return
        setMessage('Завантаження моделі…')
        const { FilesetResolver, FaceLandmarker } = await import('@mediapipe/tasks-vision')
        const assets = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm',
        )
        if (!active || !stream?.active) return
        const loaded = await FaceLandmarker.createFromOptions(assets, {
          baseOptions: {
            modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numFaces: 2,
          outputFaceBlendshapes: true,
        })
        if (!active || !stream?.active) {
          loaded.close()
          return
        }
        model = loaded
        let frame = -1
        ticker = window.setInterval(() => {
          if (!model || video.readyState < 2 || video.currentTime === frame) return
          frame = video.currentTime
          const now = performance.now()
          try {
            const signal = attention(model.detectForVideo(video, now))
            if (signal !== pending) {
              pending = signal
              pendingSince = now
            }
            if (signal === 'center' || now - pendingSince >= 2_500) {
              setMessage(messages[signal])
              setWarning(signal !== 'center')
            }
          } catch {
            stop()
            setWarning(true)
            setMessage('Аналіз камери перервано. Тест можна продовжити.')
          }
        }, 240)
      } catch {
        if (active) {
          stop()
          setWarning(true)
          setMessage('Камера або модель недоступна. Тест можна продовжити.')
        }
      }
    }
    void start()
    return () => {
      active = false
      stop()
    }
  }, [enabled])

  if (!enabled) return null
  return (
    <aside className="camera">
      <div className="camera-title"><strong>Камера</strong><button type="button" className="text-button" onClick={onDisable}>Вимкнути</button></div>
      <video ref={videoRef} autoPlay muted playsInline aria-label="Локальний перегляд камери" />
      <p className={warning ? 'camera-warning' : ''} role="status">{message}</p>
    </aside>
  )
}
