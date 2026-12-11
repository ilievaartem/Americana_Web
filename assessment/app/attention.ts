import type { FaceLandmarkerResult } from '@mediapipe/tasks-vision'
import type { AttentionObservation, GazeDirection } from '../shared/assessment'

export type CameraSignal = GazeDirection | 'center' | 'missing' | 'multiple' | 'blink'

export const sustainedGazeMs = 1900
export const maxSampleGapMs = 650

export function classifyAttention(result: FaceLandmarkerResult): CameraSignal {
  if (!result.faceLandmarks.length) return 'missing'
  if (result.faceLandmarks.length > 1) return 'multiple'
  const [face] = result.faceLandmarks
  const categories = result.faceBlendshapes[0]?.categories ?? []
  const score = (name: string) => categories.find(category => category.categoryName === name)?.score ?? 0
  if (score('eyeBlinkLeft') > 0.6 || score('eyeBlinkRight') > 0.6) return 'blink'
  const sideways = Math.max(
    Math.min(score('eyeLookInLeft'), score('eyeLookOutRight')),
    Math.min(score('eyeLookInRight'), score('eyeLookOutLeft')),
  )
  const up = Math.min(score('eyeLookUpLeft'), score('eyeLookUpRight')) / 0.65
  const down = Math.min(score('eyeLookDownLeft'), score('eyeLookDownRight')) / 0.65
  const [left, right, nose] = [face[33], face[263], face[1]]
  if (!left || !right || !nose) return 'missing'
  const eyeSpan = Math.abs(left.x - right.x)
  const noseOffset = Math.abs(nose.x - (left.x + right.x) / 2)
  if (eyeSpan < 0.08) return 'missing'
  const horizontal = Math.max(sideways / 0.52, noseOffset / eyeSpan / 0.32)
  const strongest = Math.max(horizontal, up, down)
  if (strongest <= 1) return 'center'
  if (strongest === horizontal) return 'sideways'
  return strongest === down ? 'down' : 'up'
}

export function createAttentionTracker() {
  const totals: AttentionObservation = {
    observedMs: 0,
    sideways: { count: 0, durationMs: 0 },
    down: { count: 0, durationMs: 0 },
    up: { count: 0, durationMs: 0 },
  }
  let last: { signal: GazeDirection | 'center'; at: number } | null = null
  let episode: { direction: GazeDirection; durationMs: number; creditedMs: number } | null = null
  let blink = false

  function interrupt() {
    last = null
    episode = null
    blink = false
  }

  function sample(signal: CameraSignal, now: number) {
    let detected: GazeDirection | undefined
    if (signal === 'missing' || signal === 'multiple') {
      interrupt()
      return
    }

    const gap = last ? now - last.at : 0
    if (gap < 0 || gap > maxSampleGapMs) interrupt()
    if (signal === 'blink') {
      blink = true
      return
    }

    // Measure only intervals bracketed by useful samples.
    const elapsed = last && !blink ? gap : 0
    totals.observedMs += elapsed
    if (signal === 'center') {
      episode = null
    } else {
      if (episode?.direction !== signal) episode = { direction: signal, durationMs: 0, creditedMs: 0 }
      if (last?.signal === signal) episode.durationMs += elapsed
      if (episode.durationMs >= sustainedGazeMs) {
        const total = totals[signal]
        if (episode.creditedMs === 0) {
          total.count += 1
          detected = signal
        }
        total.durationMs += episode.durationMs - episode.creditedMs
        episode.creditedMs = episode.durationMs
      }
    }
    last = { at: now, signal }
    blink = false
    return detected
  }

  function snapshot(): AttentionObservation {
    const reading = (direction: GazeDirection) => ({
      count: totals[direction].count,
      durationMs: Math.floor(totals[direction].durationMs),
    })
    return {
      observedMs: Math.floor(totals.observedMs),
      sideways: reading('sideways'),
      down: reading('down'),
      up: reading('up'),
    }
  }

  return { sample, interrupt, snapshot }
}
