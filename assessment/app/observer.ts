'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { clipboardActions, type EventKind } from '../shared/assessment'
import type { CameraStatus, FrameHandler } from './camera'
import { createMonitor, observationsOf, type ObservedEvent } from './monitor'
import { basePath } from './request'

const minimumAwayMs = 1000

/** Records what happened during the test for the teacher. It never stops the test and never judges. */
export function useObserver({ attemptId, attemptKey, typing, camera, cameraStatus }: {
  attemptId: string | null
  attemptKey: string
  typing: boolean
  camera: boolean
  cameraStatus: CameraStatus
}) {
  const [notice, setNotice] = useState('')
  const [fullscreen, setFullscreen] = useState(true)
  const typingRef = useRef(typing)
  useEffect(() => { typingRef.current = typing }, [typing])
  const monitor = useRef<ReturnType<typeof createMonitor> | null>(null)

  useEffect(() => {
    if (!attemptId) return
    const send = (event: ObservedEvent, leaving = false) => {
      // Browsers limit keepalive bodies to 64 KB, so a snapshot is dropped when the page is closing.
      const body = JSON.stringify(leaving ? { ...event, photo: undefined } : event)
      void fetch(`${basePath}/api/attempts/${attemptId}/events/`, {
        method: 'POST', keepalive: leaving, body, headers: { 'Content-Type': 'application/json', 'X-Attempt-Key': attemptKey },
      }).catch(() => undefined)
    }
    let leaving = false
    let hiddenAt: number | null = null
    let blurredAt: number | null = null
    const away = (kind: EventKind, since: number) => { if (Date.now() - since >= minimumAwayMs) send({ kind, durationMs: Date.now() - since }, leaving) }
    monitor.current = createMonitor(event => send(event, leaving))

    const visibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now()
        // One absence is one event: leaving the tab also blurs the window.
        blurredAt = null
        monitor.current?.flush()
      } else if (hiddenAt !== null) {
        away('tab-hidden', hiddenAt)
        hiddenAt = null
        setNotice('Ви виходили з вкладки тесту. Викладач побачить це у звіті.')
      }
    }
    const blur = () => { if (!document.hidden) blurredAt = Date.now() }
    const focus = () => {
      if (blurredAt !== null) away('focus-lost', blurredAt)
      blurredAt = null
    }
    const pageHide = () => {
      leaving = true
      if (hiddenAt !== null) away('tab-hidden', hiddenAt)
      monitor.current?.flush()
    }
    const clipboard = (event: Event) => {
      event.preventDefault()
      setNotice('Копіювання та вставлення під час тесту вимкнені.')
      send({ kind: 'clipboard', detail: event.type })
    }
    const screen = () => {
      const on = Boolean(document.fullscreenElement)
      setFullscreen(on)
      if (!on) send({ kind: 'fullscreen-exit' })
    }
    document.addEventListener('visibilitychange', visibility)
    document.addEventListener('fullscreenchange', screen)
    window.addEventListener('blur', blur)
    window.addEventListener('focus', focus)
    window.addEventListener('pagehide', pageHide)
    for (const action of clipboardActions) document.addEventListener(action, clipboard, true)
    return () => {
      monitor.current?.flush()
      monitor.current = null
      document.removeEventListener('visibilitychange', visibility)
      document.removeEventListener('fullscreenchange', screen)
      window.removeEventListener('blur', blur)
      window.removeEventListener('focus', focus)
      window.removeEventListener('pagehide', pageHide)
      for (const action of clipboardActions) document.removeEventListener(action, clipboard, true)
    }
  }, [attemptId, attemptKey])

  const lost = camera && ['off', 'stalled', 'failed'].includes(cameraStatus)
  useEffect(() => {
    if (!attemptId || !lost) return
    const since = Date.now()
    return () => {
      const durationMs = Date.now() - since
      if (durationMs < minimumAwayMs) return
      void fetch(`${basePath}/api/attempts/${attemptId}/events/`, {
        method: 'POST', keepalive: true, body: JSON.stringify({ kind: 'camera-lost', durationMs }), headers: { 'Content-Type': 'application/json', 'X-Attempt-Key': attemptKey },
      }).catch(() => undefined)
    }
  }, [attemptId, attemptKey, lost])

  const onFrame = useCallback<FrameHandler>((signal, phoneScore, now, snapshot) => {
    monitor.current?.sample(observationsOf(signal, phoneScore, typingRef.current), now, snapshot)
  }, [])
  return { onFrame, notice, clearNotice: useCallback(() => setNotice(''), []), fullscreen, cameraLost: lost }
}
