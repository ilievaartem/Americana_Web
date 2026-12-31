import type { FaceLandmarkerResult } from '@mediapipe/tasks-vision'
import type { EventKind, GazeDirection } from '../shared/assessment'

export type CameraSignal = GazeDirection | 'center' | 'missing' | 'multiple' | 'blink'
export type Observation = { kind: EventKind; detail?: GazeDirection; score: number }
export type ObservedEvent = { kind: EventKind; detail?: string; durationMs?: number; confidence?: number; photo?: string }

/** How long something must last before it is worth a teacher's attention. Short glances are normal. */
const minimumMs: Partial<Record<EventKind, number>> = { 'looked-away': 3000, 'face-missing': 2500, 'multiple-faces': 1500, phone: 1500 }
/** A shorter gap inside an episode is detector noise, not the end of the episode. */
const toleranceMs = 900
const maxSampleGapMs = 2000
const longestMs = 60_000

export function classifyFace(result: FaceLandmarkerResult): CameraSignal {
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

export function observationsOf(signal: CameraSignal, phoneScore: number, typing: boolean): Observation[] {
  const found: Observation[] = []
  if (signal === 'missing') found.push({ kind: 'face-missing', score: 1 })
  else if (signal === 'multiple') found.push({ kind: 'multiple-faces', score: 1 })
  // Looking down at a keyboard while typing is expected.
  else if (signal !== 'center' && signal !== 'blink' && !(signal === 'down' && typing)) found.push({ kind: 'looked-away', detail: signal, score: 1 })
  if (phoneScore > 0) found.push({ kind: 'phone', score: phoneScore })
  return found
}

type Episode = { start: number; last: number; samples: number; score: number; detail?: string; photo?: string }

/** Joins per-frame observations into episodes and reports each finished one once. */
export function createMonitor(emit: (event: ObservedEvent) => void) {
  const episodes = new Map<EventKind, Episode>()
  let previous = 0

  function close(kind: EventKind) {
    const episode = episodes.get(kind)
    episodes.delete(kind)
    if (!episode || episode.last - episode.start < (minimumMs[kind] ?? 0)) return
    // Share of the episode's frames that agreed, weighted by the detector's own score where it has one.
    emit({ kind, detail: episode.detail, durationMs: Math.round(episode.last - episode.start),
      confidence: Math.round(episode.score / episode.samples * 100) / 100, photo: episode.photo })
  }
  const flush = () => { for (const kind of [...episodes.keys()]) close(kind) }

  function sample(found: Observation[], now: number, snapshot: () => string | undefined) {
    if (now - previous > maxSampleGapMs) flush()
    previous = now
    for (const { kind, detail, score } of found) {
      const episode = episodes.get(kind) ?? { start: now, last: now, samples: 0, score: 0, detail }
      episodes.set(kind, episode)
      episode.last = now
      episode.score += score
      if (!episode.photo && now - episode.start >= (minimumMs[kind] ?? 0)) episode.photo = snapshot()
    }
    for (const [kind, episode] of episodes) {
      episode.samples += 1
      if (now - episode.last > toleranceMs || now - episode.start >= longestMs) close(kind)
    }
  }
  return { sample, flush }
}
