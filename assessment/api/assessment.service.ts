import { BadRequestException, ConflictException, GoneException, Injectable, ServiceUnavailableException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { levels, type Attempt, type Level, type Result, type Task } from '../shared/assessment'
import { challenge, foundation, opening, writing, type Question } from './questions'

type Session = {
  id: string
  expiresAt: number
  questions: Question[]
  correct: boolean[]
  position: number
  grading: boolean
  last?: { taskId: string; answer: number | string; response: Attempt }
  result?: Result
}

const duration = 25 * 60 * 1000
const total = opening.length + foundation.length + 1

function toTask({ answer: _answer, level: _level, ...task }: Question): Task {
  return task
}

@Injectable()
export class AssessmentService {
  private readonly sessions = new Map<string, Session>()
  private gradingCount = 0

  start(): Attempt {
    const now = Date.now()
    for (const [id, session] of this.sessions) {
      if (session.expiresAt < now && !session.grading) this.sessions.delete(id)
    }
    if (this.sessions.size >= 250) throw new ServiceUnavailableException('Too many active attempts')
    const session: Session = { id: randomUUID(), expiresAt: now + duration, questions: [...opening], correct: [], position: 0, grading: false }
    this.sessions.set(session.id, session)
    return this.snapshot(session)
  }

  async answer(id: string, body: unknown): Promise<Attempt> {
    const session = this.sessions.get(id)
    if (!session || session.expiresAt < Date.now()) throw new GoneException('Attempt expired')
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid answer')
    const { taskId, value } = body as Record<string, unknown>
    const last = session.last
    if (last && last.taskId === taskId && last.answer === value) return last.response
    if (session.grading || session.result) throw new ConflictException('Attempt is already being graded or completed')
    const task = this.task(session)
    if (task.id !== taskId) throw new ConflictException('Answer the current task')

    if (task.skill === 'writing') {
      if (typeof value !== 'string' || value.length > 2000) throw new BadRequestException('Invalid writing sample')
      if (this.gradingCount >= 2) throw new ServiceUnavailableException('Grader busy')
      this.gradingCount += 1
      session.grading = true
      try {
        session.result = await this.grade(session, value.trim())
      } finally {
        this.gradingCount -= 1
        session.grading = false
      }
    } else {
      const question = session.questions[session.position]
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= (question.options?.length ?? 0)) {
        throw new BadRequestException('Invalid option')
      }
      session.correct.push(value === question.answer)
      session.position += 1
      if (session.position === opening.length) {
        const score = session.correct.filter(Boolean).length
        session.questions.push(...(score >= 3 ? challenge : foundation))
      }
    }

    const response = this.snapshot(session)
    session.last = { taskId: task.id, answer: value, response }
    return response
  }

  private task(session: Session): Task {
    const question = session.questions[session.position]
    return question ? toTask(question) : writing
  }

  private snapshot(session: Session): Attempt {
    const fields = { id: session.id, position: session.position + 1, total, expiresAt: session.expiresAt }
    return session.result ? { ...fields, result: session.result } : { ...fields, task: this.task(session) }
  }

  private async grade(session: Session, sample: string): Promise<Result> {
    const url = process.env.ASSESSMENT_GRADER_URL || 'http://127.0.0.1:3102'
    try {
      const response = await fetch(url + '/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(75_000),
        body: JSON.stringify({
          objective: session.questions.map((question, index) => ({
            level: question.level, skill: question.skill, correct: session.correct[index],
          })),
          prompt: writing.prompt,
          sample,
        }),
      })
      if (!response.ok) throw new Error('Grader request failed')
      const result = await response.json() as Result
      if (!levels.includes(result.level)) throw new Error('Invalid grade')
      return result
    } catch {
      throw new ServiceUnavailableException('Grader unavailable')
    }
  }
}
