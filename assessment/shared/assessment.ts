export const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type Level = typeof levels[number]
export const skills = ['reading', 'listening', 'writing', 'speaking'] as const
export type Skill = typeof skills[number]
export type ObjectiveSkill = Extract<Skill, 'reading' | 'listening'>

export type Task = {
  id: string
  skill: Skill
  kind: 'choice' | 'dictation' | 'writing' | 'speaking'
  prompt: string
  passage?: string
  audioSrc?: string
  imageSrc?: string
  imageAlt?: string
  guidance?: string
  options?: string[]
  format?: 'odd-word' | 'word-in-context' | 'real-word' | 'photo-description'
}

export type VoiceAnswer = { audioBase64: string; mimeType: string }
export type Answer = number | string | VoiceAnswer
export const maxVoiceBytes = 1024 * 1024

export const gazeDirections = ['sideways', 'down', 'up'] as const
export type GazeDirection = typeof gazeDirections[number]
export type AttentionObservation = {
  observedMs: number
} & Record<GazeDirection, { count: number; durationMs: number }>
export type AttentionReport = AttentionObservation & { tasksObserved: number }
export type AssessmentAnalysis = { strengths: string; priority: string; practice: string }

export type SkillResult = { level: Level | null; score: number | null; feedback: string }
export type Result = {
  level: Level
  basis: 'ai' | 'partial'
  skills: Record<Skill, SkillResult>
  feedback: string
  analysis?: AssessmentAnalysis | null
  attention?: AttentionReport
}
export type Attempt = {
  id: string
  position: number
  total: number
  expiresAt: number
} & ({ task: Task; result?: never } | { task?: never; result: Result })
