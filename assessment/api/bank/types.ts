import type { Format, Level, ObjectiveSkill, OpenSkill } from '../../shared/assessment'

type Base = { id: string; level: Level; topic: string; format: Format; prompt: string; why: string }
/** In every option list the first entry is correct. Options are shuffled per attempt when served. */
export type BankItem = Base & { skill: ObjectiveSkill } & (
  | { kind: 'choice'; options: string[]; passage?: string; audio?: string }
  | { kind: 'multipart'; parts: { prompt: string; options: string[]; audio?: string }[]; passage?: string }
  | { kind: 'words'; real: string[]; invented: string[] }
  | { kind: 'gaps'; text: string }
  | { kind: 'order'; sentence: string; alternatives?: string[] }
  | { kind: 'text'; accepted: string[]; passage?: string; audio?: string }
)
export type OpenItem = {
  id: string
  skill: OpenSkill
  format: Format
  /** Lowest and highest level the prompt suits. */
  from: Level
  to: Level
  topic: string
  prompt: string
  guidance: string
  seconds: number
  image?: { src: string; alt: string }
  audio?: string
  /** Reference facts for the grader. Never sent to the student. */
  context?: string
}

export const band: Record<Level, number> = { A1: -2.5, A2: -1.5, B1: -0.5, B2: 0.5, C1: 1.5, C2: 2.5 }
