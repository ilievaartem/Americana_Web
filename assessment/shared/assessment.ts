export const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type Level = typeof levels[number]
export const objectiveSkills = ['reading', 'listening', 'grammar', 'vocabulary'] as const
export type ObjectiveSkill = typeof objectiveSkills[number]
export const openSkills = ['writing', 'speaking'] as const
export type OpenSkill = typeof openSkills[number]
export const skills = ['reading', 'listening', 'writing', 'speaking', 'grammar', 'vocabulary'] as const
export type Skill = typeof skills[number]

export const formats = [
  'real-word', 'gap-fill', 'sentence-completion', 'reading', 'interactive-reading',
  'dictation', 'listening', 'interactive-listening', 'correction', 'reconstruction',
  'photo-writing', 'open-writing', 'photo-speaking', 'extended-speaking', 'scenario',
] as const
export type Format = typeof formats[number]

export type TaskPart = { prompt: string; audioSrc?: string; options: string[] }
/** What the student's browser receives. It never contains keys, transcripts or reference descriptions. */
export type Task = {
  id: string
  skill: Skill
  kind: 'choice' | 'multipart' | 'words' | 'gaps' | 'order' | 'text' | 'writing' | 'speaking'
  format: Format
  prompt: string
  passage?: string
  audioSrc?: string
  imageSrc?: string
  imageAlt?: string
  guidance?: string
  options?: string[]
  parts?: TaskPart[]
  /** Text around the blanks: segments[0] blank[0] segments[1] blank[1] ... */
  segments?: string[]
  /** Visible first letters of every blank and the number of missing letters. */
  blanks?: { start: string; missing: number }[]
  seconds: number
}

export type VoiceAnswer = { audioBase64: string; mimeType: string }
/** null means the student skipped the task or ran out of time. */
export type Answer = number | number[] | string | string[] | VoiceAnswer | null
export const maxVoiceBytes = 1024 * 1024
export const maxTextChars = 2400

export type Confidence = 'high' | 'medium' | 'low'
export type SkillReport = {
  level: Level | null
  /** 0-100 position on this test's own scale. */
  score: number | null
  low: Level | null
  high: Level | null
  confidence: Confidence
  evidence: number
  feedback: string
}
export type Correction = { quote: string; correction: string; explanation: string }
export type Mistake = {
  taskId: string
  skill: Skill
  format: Format
  prompt: string
  given: string
  correct: string
  explanation: string
}
export const criteria = ['task', 'coherence', 'vocabulary', 'grammar', 'fluency'] as const
export type Criterion = typeof criteria[number]
export type OpenGrade = {
  taskId: string
  skill: OpenSkill
  prompt: string
  criteria: Partial<Record<Criterion, Level>>
  level: Level | null
  feedback: string
  corrections: Correction[]
  transcript?: string
  /** Reasons a teacher should read this response personally. */
  flags: string[]
}
export type Report = {
  version: 2
  level: Level | null
  score: number | null
  low: Level | null
  high: Level | null
  confidence: Confidence
  basis: 'complete' | 'partial'
  skills: Record<Skill, SkillReport>
  explanation: string[]
  strengths: string[]
  weaknesses: string[]
  nextLevel: { level: Level; steps: string[] } | null
  recommendations: string[]
  mistakes: Mistake[]
  open: OpenGrade[]
}

export type AttemptStatus = 'active' | 'grading' | 'completed' | 'interrupted'
export type Attempt = {
  id: string
  status: AttemptStatus
  position: number
  /** Upper bound: the adaptive part can stop earlier. */
  total: number
  expiresAt: number
  now: number
  task?: Task
  taskExpiresAt?: number
  report?: Report
}
/** The key is returned once, when an attempt starts or resumes. */
export type StartedAttempt = Attempt & { key: string }

export const gazeDirections = ['sideways', 'down', 'up'] as const
export type GazeDirection = typeof gazeDirections[number]
export const clipboardActions = ['copy', 'cut', 'paste', 'drop'] as const
export const eventKinds = [
  'looked-away', 'face-missing', 'multiple-faces', 'phone', 'camera-lost',
  'tab-hidden', 'focus-lost', 'fullscreen-exit', 'clipboard', 'resumed',
] as const
export type EventKind = typeof eventKinds[number]
/** Only camera observations may carry a snapshot. */
export const photoEventKinds: readonly EventKind[] = ['looked-away', 'face-missing', 'multiple-faces', 'phone']
export const eventDecisions = ['unreviewed', 'noted', 'dismissed'] as const
export type EventDecision = typeof eventDecisions[number]
export type ReviewEvent = {
  id: number
  at: number
  position: number
  kind: EventKind
  detail: string | null
  durationMs: number | null
  confidence: number | null
  hasPhoto: boolean
  decision: EventDecision
}

export const reportRetentionDays = 30
export const mediaRetentionDays = 14
export const maxEventPhotos = 12

export const invitationStates = ['pending', 'started', 'completed', 'expired', 'revoked'] as const
export type InvitationState = typeof invitationStates[number]
export const extraTimeOptions = [1, 1.25, 1.5, 2] as const
export type InvitationSettings = {
  /** Multiplies every time limit, for students who need more time. */
  extraTime: typeof extraTimeOptions[number]
  verifyEmail: boolean
  camera: boolean
}
export type Invitation = {
  id: string
  candidate: string
  email: string
  settings: InvitationSettings
  state: InvitationState
  createdAt: number
  expiresAt: number
  sentAt: number | null
  attemptId: string | null
}
/** What an unauthenticated holder of a valid link may see. */
export type InvitationView = {
  candidate: string
  emailHint: string
  needsEmail: boolean
  settings: InvitationSettings
  state: InvitationState
  verified: boolean
  expiresAt: number
}

export type ReviewSummary = {
  id: string
  candidate: string
  email: string
  startedAt: number
  finishedAt: number | null
  status: AttemptStatus
  reason: string | null
  answerCount: number
  eventCount: number
  level: Level | null
  score: number | null
}
export type ReviewedAnswer = { task: Task; value: Answer; credit?: number; correct?: string; audio?: boolean }
export type ReviewDetail = ReviewSummary & {
  answers: ReviewedAnswer[]
  events: ReviewEvent[]
  report: Report | null
  history: { id: string; startedAt: number; level: Level | null; score: number | null }[]
}

export const generatedFormats = ['reading', 'vocabulary', 'grammar'] as const
export type GeneratedFormat = typeof generatedFormats[number]
export type GeneratedItem = {
  id: string
  skill: GeneratedFormat
  level: Level
  topic: string
  passage: string
  prompt: string
  options: string[]
  explanation: string
  status: 'draft' | 'approved' | 'rejected'
  checks: { name: string; passed: boolean; detail: string }[]
  createdAt: number
}
