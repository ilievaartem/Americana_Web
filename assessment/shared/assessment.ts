export const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type Level = typeof levels[number]
export type Skill = 'language' | 'reading' | 'listening'
export type Task = {
  id: string
  skill: Skill | 'writing'
  prompt: string
  passage?: string
  audio?: string
  options?: string[]
}
export type Result = {
  level: Level
  objectiveLevel: Level
  writingLevel: Level | null
  basis: 'ai' | 'objective'
  skills: Record<Skill, { correct: number; total: number }>
  feedback: string
}
export type Attempt = {
  id: string
  position: number
  total: number
  expiresAt: number
} & ({ task: Task; result?: never } | { task?: never; result: Result })
