import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  type OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common'
import { createHash, randomUUID } from 'node:crypto'
import {
  levels,
  clipboardActions,
  exitReasons,
  gazeDirections,
  maxVoiceBytes,
  skills,
  type Answer,
  type Attempt,
  type AttentionObservation,
  type AttentionReport,
  type GazeDirection,
  type Level,
  type ObjectiveSkill,
  type Result,
  type Task,
  type VoiceAnswer,
} from '../shared/assessment'
import { challenge, foundation, opening, speaking, vocabulary, writing, type ObjectiveQuestion } from './questions'
import { ReviewStore } from './review.store'

type ObjectiveEvidence = { level: Level; skill: ObjectiveSkill; credit: number; format: NonNullable<Task['format']> | Task['kind'] }
type WrittenEvidence = { taskId: string; prompt: string; sample: string; context?: string }
type SpokenEvidence = VoiceAnswer & { prompt: string; context?: string }
type Session = {
  id: string
  expiresAt: number
  objectiveQuestions: ObjectiveQuestion[]
  objective: ObjectiveEvidence[]
  writing: WrittenEvidence[]
  speaking: SpokenEvidence[]
  position: number
  grading: boolean
  interrupted?: boolean
  audioChars: number
  attention?: AttentionReport
  last?: { taskId: string; answerDigest: string; response: Attempt }
  finalRetry?: { taskId: string; answerDigest: string; until: number }
  result?: Result
}

const duration = 35 * 60 * 1000
const resultRetention = 5 * 60 * 1000
const objectiveCount = opening.length + foundation.length + vocabulary.length
const total = objectiveCount + writing.length + speaking.length
const maxAttempts = 250
const maxRetainedAudioChars = 48 * 1024 * 1024
const maxBase64Length = Math.ceil(maxVoiceBytes / 3) * 4
const supportedMime = /^(audio\/(?:webm|ogg|mp4|wav))(?:\s*;\s*codecs\s*=\s*(?:"[\w., -]+"|[\w., -]+))?$/i

if (foundation.length !== challenge.length) throw new Error('Branches must have equal lengths')

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cameraCheckedBody(value: unknown): Record<string, unknown> {
  if (!isRecord(value) || value.cameraReady !== true) {
    throw new BadRequestException('Camera must be active')
  }
  // This signals the application camera gate; it cannot attest browser state independently.
  return value
}

function wholeWithin(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maximum
}

function readAttention(value: unknown): AttentionObservation | undefined {
  if (value === undefined || value === null) return undefined
  if (!isRecord(value) || !wholeWithin(value.observedMs, duration)) {
    throw new BadRequestException('Invalid camera observation')
  }
  const { observedMs } = value
  const readDirection = (direction: unknown) => {
    if (!isRecord(direction) || !wholeWithin(direction.durationMs, observedMs)
      || !wholeWithin(direction.count, direction.durationMs)
      || (direction.count === 0 && direction.durationMs > 0)) {
      throw new BadRequestException('Invalid camera direction')
    }
    return { count: direction.count, durationMs: direction.durationMs }
  }
  const sideways = readDirection(value.sideways)
  const down = readDirection(value.down)
  const up = readDirection(value.up)
  if (sideways.durationMs + down.durationMs + up.durationMs > observedMs) {
    throw new BadRequestException('Camera directions exceed observed time')
  }
  return observedMs > 0 ? { observedMs, sideways, down, up } : undefined
}

function addAttention(previous: AttentionReport | undefined, current: AttentionObservation): AttentionReport {
  if (!previous) return { ...current, tasksObserved: 1 }
  const observedMs = previous.observedMs + current.observedMs
  if (observedMs > duration) throw new BadRequestException('Camera observations exceed attempt time')
  const addDirection = (direction: GazeDirection) => ({
    count: previous[direction].count + current[direction].count,
    durationMs: previous[direction].durationMs + current[direction].durationMs,
  })
  return {
    tasksObserved: previous.tasksObserved + 1,
    observedMs,
    sideways: addDirection('sideways'),
    down: addDirection('down'),
    up: addDirection('up'),
  }
}

function looksLikeAudio(bytes: Buffer, mime: string): boolean {
  switch (mime) {
    case 'audio/webm': return bytes.readUInt32BE(0) === 0x1a45dfa3
    case 'audio/ogg': return bytes.toString('ascii', 0, 4) === 'OggS'
    case 'audio/mp4': return bytes.toString('ascii', 4, 8) === 'ftyp'
    case 'audio/wav': return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE'
    default: return false
  }
}

function readAnswer(value: unknown): Answer {
  if (typeof value === 'number' && Number.isInteger(value)) return value
  if (typeof value === 'string' && value.length <= 2400 && value.trim()) return value.trim()
  if (!isRecord(value)) throw new BadRequestException('Invalid answer')
  const { audioBase64, mimeType } = value
  if (
    typeof audioBase64 !== 'string'
    || audioBase64.length > maxBase64Length
    || audioBase64.length < 16
    || audioBase64.length % 4 !== 0
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(audioBase64)
    || typeof mimeType !== 'string'
    || mimeType.length > 80
  ) throw new BadRequestException('Invalid recording')
  const mime = supportedMime.exec(mimeType.trim())?.[1].toLowerCase()
  if (!mime) throw new BadRequestException('Unsupported recording type')
  const bytes = Buffer.from(audioBase64, 'base64')
  if (bytes.length > maxVoiceBytes || bytes.length < 12 || !looksLikeAudio(bytes, mime)) {
    throw new BadRequestException('Invalid recording container')
  }
  return { audioBase64, mimeType: mime }
}

function digest(answer: Answer): string {
  return createHash('sha256').update(JSON.stringify(answer)).digest('hex')
}

function words(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+/g) ?? []
}

export function dictationCredit(expected: string, actual: string): number {
  const reference = words(expected)
  const answer = words(actual)
  let row = Array.from({ length: answer.length + 1 }, (_, index) => index)
  for (const [index, word] of reference.entries()) {
    const next = [index + 1]
    for (const [j, candidate] of answer.entries()) {
      next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + Number(candidate !== word)))
    }
    row = next
  }
  return Math.max(0, 1 - row[answer.length] / Math.max(1, reference.length))
}

function readAnalysis(value: unknown): Result['analysis'] {
  if (!isRecord(value)) return undefined
  const { strengths, priority, practice } = value
  const valid = (field: unknown): field is string => typeof field === 'string' && field.length <= 500 && Boolean(field.trim())
  if (!valid(strengths) || !valid(priority) || !valid(practice)) return undefined
  return { strengths: strengths.trim(), priority: priority.trim(), practice: practice.trim() }
}

function parseGrade(value: unknown): Result {
  const hasLevel = (level: unknown): level is Level => levels.some(item => item === level)
  if (
    !isRecord(value)
    || !hasLevel(value.level)
    || (value.basis !== 'ai' && value.basis !== 'partial')
    || typeof value.feedback !== 'string'
    || !isRecord(value.skills)
  ) throw new Error('Invalid grade')
  for (const skill of skills) {
    const score = value.skills[skill]
    if (
      !isRecord(score)
      || (score.level !== null && !hasLevel(score.level))
      || (score.score !== null && (typeof score.score !== 'number' || !Number.isFinite(score.score) || score.score < 0 || score.score > 100))
      || typeof score.feedback !== 'string'
    ) throw new Error('Invalid skill score')
  }
  const analysis = readAnalysis(value.analysis)
  return { level: value.level, basis: value.basis, skills: value.skills as Result['skills'], feedback: value.feedback, analysis }
}

@Injectable()
export class AssessmentService implements OnModuleDestroy {
  private readonly sessions = new Map<string, Session>()
  private readonly cleanup = setInterval(() => {
    this.expire()
    this.review.cleanup()
  }, 30_000).unref()
  private gradingCount = 0
  private retainedAudioChars = 0

  constructor(private readonly review: ReviewStore) {}

  onModuleDestroy() {
    clearInterval(this.cleanup)
  }

  start(body: unknown): Attempt {
    const { code, consent } = cameraCheckedBody(body)
    if (consent !== true) throw new BadRequestException('Recording consent is required')
    const now = Date.now()
    this.expire(now)
    if (this.sessions.size >= maxAttempts) throw new ServiceUnavailableException('Too many active attempts')
    const session: Session = {
      id: randomUUID(),
      expiresAt: now + duration,
      objectiveQuestions: [...opening],
      objective: [],
      writing: [],
      speaking: [],
      position: 0,
      grading: false,
      audioChars: 0,
    }
    this.review.start(session.id, code, now)
    this.sessions.set(session.id, session)
    return this.snapshot(session)
  }

  async answer(id: string, body: unknown): Promise<Attempt> {
    const session = this.sessions.get(id)
    const now = Date.now()
    if (!session || session.interrupted || Math.max(session.expiresAt, session.finalRetry?.until ?? 0) < now) {
      throw new GoneException('Attempt expired')
    }
    const { taskId, value, attention } = cameraCheckedBody(body)
    if (typeof taskId !== 'string') throw new BadRequestException('Invalid task ID')
    const answer = readAnswer(value)
    const answerDigest = digest(answer)
    if (
      session.expiresAt < now
      && (session.finalRetry?.taskId !== taskId || session.finalRetry.answerDigest !== answerDigest)
    ) throw new GoneException('Attempt expired')
    const last = session.last
    if (last && last.taskId === taskId && last.answerDigest === answerDigest) return last.response
    if (session.grading || session.result) throw new ConflictException('Attempt is already being graded or completed')
    const task = this.task(session)
    if (task.id !== taskId) throw new ConflictException('Answer the current task')
    // Text-entry activities are excluded because looking at the keyboard is expected.
    const observation = task.kind === 'writing' || task.kind === 'dictation' ? undefined : readAttention(attention)
    const observed = observation ? addAttention(session.attention, observation) : session.attention

    switch (task.kind) {
      case 'choice':
      case 'dictation':
        this.recordObjective(session, answer)
        break
      case 'writing': {
        if (typeof answer !== 'string') throw new BadRequestException('Invalid written response')
        const { context } = writing[session.position - objectiveCount]
        this.review.answer(id, session.position, { task, value: answer })
        session.writing.push({ taskId: task.id, prompt: task.prompt, sample: answer, context })
        break
      }
      case 'speaking': {
        if (typeof answer !== 'object') throw new BadRequestException('Recording required')
        const grading = this.recordAudio(session, task, answer, answerDigest, now, observed)
        if (grading) await grading
        break
      }
    }

    session.attention = observed
    session.position += 1
    const response = this.snapshot(session)
    session.last = { taskId, answerDigest, response }
    return response
  }

  interrupt(id: string, body: unknown) {
    const reason = isRecord(body) ? exitReasons.find(item => item === body.reason) : undefined
    if (!reason) throw new BadRequestException('Invalid exit reason')
    const session = this.sessions.get(id)
    if (!session || session.interrupted || session.result) return
    this.review.interrupt(id, reason)
    session.interrupted = true
    if (!session.grading) {
      this.releaseEvidence(session)
      this.sessions.delete(id)
    }
  }

  event(id: string, body: unknown) {
    const session = this.sessions.get(id)
    if (!session || session.interrupted || session.result || session.grading || session.expiresAt < Date.now()) {
      throw new GoneException('Attempt expired')
    }
    if (!isRecord(body)) throw new BadRequestException('Invalid event')
    const task = this.task(session)
    if (body.taskId !== task.id) return
    const at = Date.now()
    const position = session.position + 1
    if (body.kind === 'clipboard' && clipboardActions.some(action => action === body.detail)) {
      this.review.event(id, { at, position, kind: 'clipboard', detail: String(body.detail) })
      return
    }
    if (body.kind !== 'gaze' || !gazeDirections.some(direction => direction === body.detail)) {
      throw new BadRequestException('Invalid event type')
    }
    if (task.kind === 'writing' || task.kind === 'dictation') return
    const photo = body.photo
    if (photo !== undefined && (typeof photo !== 'string' || photo.length > 80_000 || !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(photo))) {
      throw new BadRequestException('Invalid camera snapshot')
    }
    this.review.event(id, { at, position, kind: 'gaze', detail: String(body.detail), photo })
  }

  private recordObjective(session: Session, answer: Answer) {
    const { task, level, key } = session.objectiveQuestions[session.position]
    let credit: number
    if (typeof key === 'number') {
      if (typeof answer !== 'number' || answer < 0 || answer >= task.options!.length) {
        throw new BadRequestException('Invalid choice')
      }
      credit = Number(answer === key)
    } else {
      if (typeof answer !== 'string' || answer.length > 300) throw new BadRequestException('Invalid dictation')
      credit = dictationCredit(key, answer)
    }
    this.review.answer(session.id, session.position, { task, value: answer, credit })
    session.objective.push({ level, skill: task.skill, credit, format: task.format ?? task.kind })
    if (session.objective.length === opening.length) {
      const score = session.objective.reduce((sum, item) => sum + item.credit, 0)
      session.objectiveQuestions.push(...(score >= 4 ? challenge : foundation), ...vocabulary)
    }
  }

  private recordAudio(session: Session, task: Task, answer: VoiceAnswer, answerDigest: string, receivedAt: number, attention?: AttentionReport) {
    const final = session.position === total - 1
    if ((final && this.gradingCount >= 2) || this.retainedAudioChars + answer.audioBase64.length > maxRetainedAudioChars) {
      throw new ServiceUnavailableException('Grader busy')
    }
    if (!final) this.review.answer(session.id, session.position, { task, value: answer })
    const context = speaking[session.position - objectiveCount - writing.length].context
    const sample = { prompt: task.prompt, ...answer, context }
    const evidenceChars = answer.audioBase64.length
    this.retainedAudioChars += evidenceChars
    session.audioChars += evidenceChars
    session.speaking.push(sample)
    if (final) {
      if (receivedAt <= session.expiresAt) {
        session.finalRetry = { taskId: task.id, answerDigest, until: session.expiresAt + resultRetention }
      }
      return this.finishGrade(session, task, answer, evidenceChars, attention)
    }
  }

  private async finishGrade(session: Session, task: Task, answer: VoiceAnswer, evidenceChars: number, attention?: AttentionReport) {
    this.gradingCount += 1
    session.grading = true
    try {
      const grade = await this.grade(session)
      if (session.interrupted) throw new GoneException('Attempt interrupted')
      const result = attention ? { ...grade, attention } : grade
      this.review.answer(session.id, session.position, { task, value: answer }, result)
      session.result = result
      session.expiresAt = Date.now() + resultRetention
      session.finalRetry = undefined
      this.releaseEvidence(session)
    } catch (error) {
      session.speaking.pop()
      session.audioChars -= evidenceChars
      this.retainedAudioChars -= evidenceChars
      if (session.interrupted) {
        this.releaseEvidence(session)
        this.sessions.delete(session.id)
      }
      throw error
    } finally {
      this.gradingCount -= 1
      session.grading = false
    }
  }

  private expire(now = Date.now()) {
    for (const [id, session] of this.sessions) {
      if (Math.max(session.expiresAt, session.finalRetry?.until ?? 0) >= now || session.grading) continue
      if (!session.result) this.review.interrupt(id, 'expired')
      this.releaseEvidence(session)
      this.sessions.delete(id)
    }
  }

  private releaseEvidence(session: Session) {
    this.retainedAudioChars -= session.audioChars
    session.audioChars = 0
    session.speaking = []
    session.writing = []
  }

  private task(session: Session): Task {
    const { position } = session
    if (position < objectiveCount) return session.objectiveQuestions[position].task
    if (position < objectiveCount + writing.length) return writing[position - objectiveCount].task
    return speaking[position - objectiveCount - writing.length].task
  }

  private snapshot(session: Session): Attempt {
    const fields = { id: session.id, position: Math.min(session.position + 1, total), total, expiresAt: session.expiresAt }
    return session.result ? { ...fields, result: session.result } : { ...fields, task: this.task(session) }
  }

  private async grade(session: Session): Promise<Result> {
    const url = process.env.ASSESSMENT_GRADER_URL || 'http://127.0.0.1:3102'
    try {
      const response = await fetch(url + '/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(240_000),
        body: JSON.stringify({
          objective: session.objective,
          writing: session.writing,
          speaking: session.speaking,
        }),
      })
      if (!response.ok) throw new Error('Grader request failed')
      return parseGrade(await response.json())
    } catch {
      throw new ServiceUnavailableException('Grader unavailable')
    }
  }
}
