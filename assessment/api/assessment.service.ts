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
  maxVoiceBytes,
  skills,
  type Answer,
  type Attempt,
  type Level,
  type ObjectiveSkill,
  type Result,
  type Task,
  type VoiceAnswer,
} from '../shared/assessment'
import { challenge, foundation, opening, speaking, writing, type ObjectiveQuestion } from './questions'

type ObjectiveEvidence = { level: Level; skill: ObjectiveSkill; credit: number }
type WrittenEvidence = { prompt: string; sample: string }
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
  audioChars: number
  last?: { taskId: string; answerDigest: string; response: Attempt }
  finalRetry?: { taskId: string; answerDigest: string; until: number }
  result?: Result
}

const duration = 35 * 60 * 1000
const resultRetention = 5 * 60 * 1000
const total = opening.length + foundation.length + writing.length + speaking.length
const openTaskIndex = total - writing.length - speaking.length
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
  return value as Result
}

@Injectable()
export class AssessmentService implements OnModuleDestroy {
  private readonly sessions = new Map<string, Session>()
  private readonly cleanup = setInterval(() => this.expire(), 30_000).unref()
  private gradingCount = 0
  private retainedAudioChars = 0

  onModuleDestroy() {
    clearInterval(this.cleanup)
  }

  start(body: unknown): Attempt {
    cameraCheckedBody(body)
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
    this.sessions.set(session.id, session)
    return this.snapshot(session)
  }

  async answer(id: string, body: unknown): Promise<Attempt> {
    const session = this.sessions.get(id)
    const now = Date.now()
    if (!session || Math.max(session.expiresAt, session.finalRetry?.until ?? 0) < now) {
      throw new GoneException('Attempt expired')
    }
    const { taskId, value } = cameraCheckedBody(body)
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

    switch (task.kind) {
      case 'choice':
      case 'dictation':
        this.recordObjective(session, answer)
        break
      case 'writing':
        if (typeof answer !== 'string') throw new BadRequestException('Invalid written response')
        session.writing.push({ prompt: task.prompt, sample: answer })
        break
      case 'speaking': {
        if (typeof answer !== 'object') throw new BadRequestException('Recording required')
        const grading = this.recordAudio(session, task, answer, answerDigest, now)
        if (grading) await grading
        break
      }
    }

    session.position += 1
    const response = this.snapshot(session)
    session.last = { taskId, answerDigest, response }
    return response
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
    session.objective.push({ level, skill: task.skill, credit })
    if (session.objective.length === opening.length) {
      const score = session.objective.reduce((sum, item) => sum + item.credit, 0)
      session.objectiveQuestions.push(...(score >= 4 ? challenge : foundation))
    }
  }

  private recordAudio(session: Session, task: Task, answer: VoiceAnswer, answerDigest: string, receivedAt: number) {
    const final = session.position === total - 1
    if ((final && this.gradingCount >= 2) || this.retainedAudioChars + answer.audioBase64.length > maxRetainedAudioChars) {
      throw new ServiceUnavailableException('Grader busy')
    }
    const context = speaking[session.position - openTaskIndex - writing.length].context
    const sample = { prompt: task.prompt, ...answer, context }
    const evidenceChars = answer.audioBase64.length
    this.retainedAudioChars += evidenceChars
    session.audioChars += evidenceChars
    session.speaking.push(sample)
    if (final) {
      if (receivedAt <= session.expiresAt) {
        session.finalRetry = { taskId: task.id, answerDigest, until: session.expiresAt + resultRetention }
      }
      return this.finishGrade(session, evidenceChars)
    }
  }

  private async finishGrade(session: Session, evidenceChars: number) {
    this.gradingCount += 1
    session.grading = true
    try {
      session.result = await this.grade(session)
      session.expiresAt = Date.now() + resultRetention
      session.finalRetry = undefined
      this.releaseEvidence(session)
    } catch (error) {
      session.speaking.pop()
      session.audioChars -= evidenceChars
      this.retainedAudioChars -= evidenceChars
      throw error
    } finally {
      this.gradingCount -= 1
      session.grading = false
    }
  }

  private expire(now = Date.now()) {
    for (const [id, session] of this.sessions) {
      if (Math.max(session.expiresAt, session.finalRetry?.until ?? 0) >= now || session.grading) continue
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
    if (position < openTaskIndex) return session.objectiveQuestions[position].task
    if (position < openTaskIndex + writing.length) return writing[position - openTaskIndex]
    return speaking[position - openTaskIndex - writing.length].task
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
