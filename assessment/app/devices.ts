'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { CameraStatus } from './camera'

/** Owns the camera and microphone. Nothing is requested before connect() is called after consent. */
export function useDevices(camera: boolean) {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('off')
  const [microphone, setMicrophone] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState('')
  const current = useRef<MediaStream | null>(null)
  const generation = useRef(0)

  const stop = useCallback(() => {
    generation.current += 1
    current.current?.getTracks().forEach(track => track.stop())
    current.current = null
    setStream(null)
    setCameraStatus('off')
    setMicrophone(false)
    setConnecting(false)
  }, [])
  useEffect(() => () => {
    generation.current += 1
    current.current?.getTracks().forEach(track => track.stop())
  }, [])

  const connect = useCallback(async () => {
    stop()
    const turn = generation.current
    setConnecting(true)
    setError('')
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Потрібен сучасний браузер. Відкрийте сторінку через HTTPS або localhost.')
      }
      const acquired = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: { ideal: 1 } },
        video: camera && { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      })
      if (turn !== generation.current) return acquired.getTracks().forEach(track => track.stop())
      const [mic] = acquired.getAudioTracks()
      const update = () => { if (turn === generation.current) setMicrophone(mic.readyState === 'live' && !mic.muted) }
      for (const name of ['ended', 'mute', 'unmute']) mic.addEventListener(name, update)
      current.current = acquired
      setStream(acquired)
      update()
    } catch (failure) {
      if (turn !== generation.current) return
      setError(!(failure instanceof DOMException) ? (failure as Error).message : failure.name === 'NotAllowedError'
        ? 'Доступ до камери або мікрофона відхилено. Дозвольте доступ у налаштуваннях сайту й повторіть.'
        : 'Камера або мікрофон недоступні. Перевірте підключення та закрийте інші програми, які ними користуються.')
    } finally { if (turn === generation.current) setConnecting(false) }
  }, [camera, stop])

  return { stream, cameraStatus, setCameraStatus, microphone, connecting, error, connect, stop, ready: microphone && (!camera || cameraStatus === 'center') }
}
export type Devices = ReturnType<typeof useDevices>
