import type { FaceLandmarkerResult } from '@mediapipe/tasks-vision'

export type CameraSignal = 'center' | 'away' | 'missing' | 'multiple' | 'blink'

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
  const vertical = Math.max(
    Math.min(score('eyeLookUpLeft'), score('eyeLookUpRight')),
    Math.min(score('eyeLookDownLeft'), score('eyeLookDownRight')),
  )
  const [left, right, nose] = [face[33], face[263], face[1]]
  if (!left || !right || !nose) return 'missing'
  const eyeSpan = Math.abs(left.x - right.x)
  const noseOffset = Math.abs(nose.x - (left.x + right.x) / 2)
  if (eyeSpan < 0.08) return 'missing'
  return sideways > 0.52 || vertical > 0.65 || noseOffset / eyeSpan > 0.32 ? 'away' : 'center'
}
