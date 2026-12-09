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
}

export type VoiceAnswer = { audioBase64: string; mimeType: string }
export type Answer = number | string | VoiceAnswer
export const maxVoiceBytes = 1024 * 1024

export type SkillResult = { level: Level | null; score: number | null; feedback: string }
export type Result = {
  level: Level
  basis: 'ai' | 'partial'
  skills: Record<Skill, SkillResult>
  feedback: string
}
export type Attempt = {
  id: string
  position: number
  total: number
  expiresAt: number
} & ({ task: Task; result?: never } | { task?: never; result: Result })
