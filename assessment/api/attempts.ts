import { BadRequestException, ConflictException, GoneException, Injectable, Logger, UnauthorizedException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import {
  clipboardActions, criteria, eventKinds, gazeDirections, levels, maxEventPhotos, mediaRetentionDays, photoEventKinds, reportRetentionDays,
  type Answer, type Attempt, type AttemptStatus, type EventKind, type GeneratedItem, type Mistake, type Report, type StartedAttempt, type Task, type VoiceAnswer,
} from '../shared/assessment'
import { bank, open, toEngineItem, type BankItem, type OpenItem } from './bank'
import { config } from './config'
import { digest, isToken, newToken } from './crypto'
import { Database } from './database'
import { estimate, nextItem, type EngineResponse } from './engine'
import { Invitations, isRecord, readEmail } from './invitations'
import { InvalidAnswer, present, presentOpen, readVoice, readWriting, score } from './items'
import { Mailer, studentReport, teacherReport } from './mailer'
import { buildReport, toLevel, type OpenResult } from './report'

const minute = 60_000
const day = 86_400_000
const testDuration = 60 * minute
/** Covers upload time and clock differences, so an answer sent at zero still counts. */
const grace = 20_000
const limits = { min: 16, max: 22, targetSe: .5 }
const openCount = 5
const maxEvents = 200

type State = {
  seed: string
  extraTime: number
  camera: boolean
  expiresAt: number
  objective: { id: string; credit: number }[]
  /** Filled when the adaptive part ends, because the prompts depend on the level it found. */
  plan: string[]
  openDone: number
  current: { id: string; expiresAt: number }
  lastTaskId?: string
  grades: Record<string, OpenResult>
}
type Row = Record<string, unknown>
const openById = new Map(open.map(item => [item.id, item]))
const bankById = new Map(bank.map(item => [item.id, item]))

export function fromGenerated(item: GeneratedItem): BankItem {
  return { id: item.id, skill: item.skill, level: item.level, topic: item.topic, kind: 'choice', format: item.skill === 'reading' ? 'reading' : 'sentence-completion',
    prompt: item.prompt, passage: item.passage, options: item.options, why: item.explanation }
}

@Injectable()
export class Attempts implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Attempts')
  private readonly timer = setInterval(() => this.sweep(), 30_000).unref()
  private grading = false
  private stopped = false

  constructor(private readonly store: Database, private readonly invitations: Invitations, private readonly mailer: Mailer) {}
  onModuleInit() { this.sweep(); void this.gradeQueue() }
  onModuleDestroy() { this.stopped = true; clearInterval(this.timer) }

  /** Starts the single attempt of an invitation, or resumes it after an interruption. */
  start(body: unknown): StartedAttempt {
    if (!isRecord(body) || body.consent !== true) throw new BadRequestException('Consent is required')
    const invitation = this.invitations.open(body.token)
    const key = newToken()
    if (invitation.attemptId) {
      // A new key signs out any other browser that was using the attempt.
      this.store.run('UPDATE attempts SET key_digest = ? WHERE id = ?', digest(key), invitation.attemptId)
      const row = this.row(invitation.attemptId)
      if (row.status === 'active') this.addEvent(row, 'resumed')
      return { ...this.snapshot(row), key }
    }
    const { settings } = invitation
    if (settings.camera && body.cameraReady !== true) throw new BadRequestException('Camera must be active')
    const email = invitation.email || readEmail(body.email)
    if (settings.verifyEmail && !invitation.verified) throw new BadRequestException('Verify the email address first')
    const candidate = invitation.candidate || (typeof body.candidate === 'string' ? body.candidate.trim().slice(0, 100) : '')
    if (!candidate) throw new BadRequestException('Name is required')
    const now = Date.now()
    const id = randomUUID()
    const state: State = { seed: randomUUID(), extraTime: settings.extraTime, camera: settings.camera, expiresAt: now + testDuration * settings.extraTime,
      objective: [], plan: [], openDone: 0, current: { id: '', expiresAt: 0 }, grades: {} }
    this.advance(state, email, id)
    this.store.transaction(() => {
      this.store.run('UPDATE invitations SET candidate = ?, email = ? WHERE id = ?', candidate, email, invitation.id)
      this.store.run(`INSERT INTO attempts (id, candidate, email, started_at, status, invitation_id, key_digest, state) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)`,
        id, candidate, email, now, invitation.id, digest(key), JSON.stringify(state))
    })
    return { ...this.snapshot(this.row(id)), key }
  }

  get(id: string, key: unknown): Attempt { return this.snapshot(this.authorized(id, key)) }

  answer(id: string, key: unknown, body: unknown): Attempt {
    const row = this.authorized(id, key)
    if (!isRecord(body) || typeof body.taskId !== 'string') throw new BadRequestException('Invalid answer')
    const state = this.stateOf(row)
    // A repeated request after a lost response must not answer the following task.
    if (state.lastTaskId === body.taskId) return this.snapshot(row)
    if (row.status !== 'active') throw new GoneException('Attempt is closed')
    const now = Date.now()
    if (state.current.id !== body.taskId) throw new ConflictException('Answer the current task')
    const late = now > Math.min(state.current.expiresAt, state.expiresAt) + grace
    let value = (late ? null : body.value ?? null) as Answer
    const position = state.objective.length + state.openDone
    const openItem = openById.get(state.current.id)
    try {
      if (openItem) {
        if (value !== null) value = openItem.skill === 'speaking' ? readVoice(value) : readWriting(value) || null
        this.record(id, position, presentOpen(openItem), value)
        state.openDone += 1
      } else {
        const item = this.item(state.current.id)
        const { credit, correct } = score(item, state.seed, value)
        this.record(id, position, present(item, state.seed), value, credit, correct)
        state.objective.push({ id: item.id, credit })
      }
    } catch (error) {
      if (error instanceof InvalidAnswer) throw new BadRequestException(error.message)
      throw error
    }
    state.lastTaskId = body.taskId
    const more = now < state.expiresAt && this.advance(state, String(row.email), id)
    this.save(id, state)
    if (!more) this.finish(id, now < state.expiresAt ? null : 'expired')
    return this.snapshot(this.row(id))
  }

  /** Ends early at the student's request. Answers given so far are still scored. */
  end(id: string, key: unknown): Attempt {
    if (this.authorized(id, key).status === 'active') this.finish(id, 'candidate-ended')
    return this.snapshot(this.row(id))
  }

  cancel(id: string) {
    this.store.run(`UPDATE attempts SET status = 'interrupted', reason = 'revoked', finished_at = ?, key_digest = NULL WHERE id = ? AND status IN ('active', 'grading')`, Date.now(), id)
  }

  regrade(id: string) {
    const row = this.row(id)
    const failed = row.reason === 'scoring-failed'
    if ((row.status !== 'completed' && !failed) || !row.state) throw new ConflictException('Only a completed attempt can be scored again')
    this.save(id, { ...this.stateOf(row), grades: {} })
    this.store.run(`UPDATE attempts SET status = 'grading', reason = ? WHERE id = ?`, failed ? null : row.reason as string | null, id)
    void this.gradeQueue()
  }

  event(id: string, key: unknown, body: unknown) {
    const row = this.authorized(id, key)
    if (row.status !== 'active') return
    const kind = isRecord(body) ? eventKinds.find(item => item === body.kind) : undefined
    if (!isRecord(body) || !kind || kind === 'resumed') throw new BadRequestException('Invalid event')
    const details: readonly string[] = kind === 'clipboard' ? clipboardActions : kind === 'looked-away' ? gazeDirections : []
    const detail = body.detail ?? null
    const duration = body.durationMs ?? null
    const confidence = body.confidence ?? null
    if ((detail !== null && !details.includes(String(detail)))
      || (duration !== null && (typeof duration !== 'number' || !(duration >= 0 && duration <= 4 * testDuration)))
      || (confidence !== null && (typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)))) throw new BadRequestException('Invalid event')
    const camera = photoEventKinds.includes(kind) || kind === 'camera-lost'
    if (camera && !this.stateOf(row).camera) throw new BadRequestException('Camera monitoring is off')
    const { photo } = body
    if (photo !== undefined && (!photoEventKinds.includes(kind) || typeof photo !== 'string' || photo.length > 80_000 || !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(photo))) {
      throw new BadRequestException('Invalid snapshot')
    }
    this.addEvent(row, kind, { detail: detail as string | null, duration: duration as number | null, confidence: confidence as number | null, photo })
  }

  report(token: unknown) {
    const row = this.byReport(token)
    return { candidate: String(row.candidate), finishedAt: Number(row.finished_at), report: JSON.parse(String(row.report)) as Report }
  }
  /** Erasure at the student's request: answers, recordings, snapshots, report and invitation. */
  erase(token: unknown) { this.remove(String(this.byReport(token).id)) }
  remove(id: string) {
    this.store.transaction(() => {
      const row = this.store.get('SELECT invitation_id FROM attempts WHERE id = ?', id)
      this.store.run('DELETE FROM attempts WHERE id = ?', id)
      if (row?.invitation_id) this.store.run('DELETE FROM invitations WHERE id = ?', String(row.invitation_id))
    })
  }

  private byReport(token: unknown) {
    const row = isToken(token) && this.store.get('SELECT * FROM attempts WHERE report_digest = ? AND report IS NOT NULL', digest(token))
    if (!row) throw new UnauthorizedException('Report not found')
    return row
  }
  private authorized(id: string, key: unknown) {
    const row = isToken(key) && this.store.get('SELECT * FROM attempts WHERE id = ? AND key_digest = ?', id, digest(key))
    if (!row) throw new UnauthorizedException('Attempt not found')
    return row
  }
  private row(id: string): Row { return this.store.get('SELECT * FROM attempts WHERE id = ?', id)! }
  private stateOf(row: Row) { return JSON.parse(String(row.state)) as State }
  private save(id: string, state: State) { this.store.run('UPDATE attempts SET state = ? WHERE id = ?', JSON.stringify(state), id) }
  private record(id: string, position: number, task: Task, value: Answer, credit: number | null = null, correct: string | null = null) {
    this.store.run('INSERT OR REPLACE INTO answers VALUES (?, ?, ?, ?, ?, ?)', id, position, JSON.stringify(task), this.store.vault.seal(JSON.stringify(value)), credit, correct)
  }
  private addEvent(row: Row, kind: EventKind, extra: { detail?: string | null; duration?: number | null; confidence?: number | null; photo?: string } = {}) {
    const id = String(row.id)
    const totals = this.store.get('SELECT count(*) AS events, count(photo) AS photos FROM events WHERE attempt_id = ?', id)
    if (Number(totals?.events) >= maxEvents) return
    const state = this.stateOf(row)
    const photo = extra.photo && Number(totals?.photos) < maxEventPhotos ? this.store.vault.seal(extra.photo) : null
    this.store.run('INSERT INTO events (attempt_id, at, position, kind, detail, duration, confidence, photo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, Date.now(), state.objective.length + state.openDone + 1, kind, extra.detail ?? null, extra.duration == null ? null : Math.round(extra.duration), extra.confidence ?? null, photo)
  }

  private item(id: string): BankItem {
    const item = bankById.get(id)
    if (item) return item
    const row = this.store.get('SELECT payload FROM items WHERE id = ?', id)
    if (!row) throw new Error('Unknown item')
    return fromGenerated(JSON.parse(String(row.payload)))
  }
  private pool() {
    const generated = this.store.all(`SELECT payload FROM items WHERE status = 'approved'`).map(row => fromGenerated(JSON.parse(String(row.payload))))
    return [...bank, ...generated].map(toEngineItem)
  }
  private responses(state: State): EngineResponse[] {
    return state.objective.map(({ id, credit }) => ({ item: toEngineItem(this.item(id)), credit }))
  }
  private seen(email: string, attemptId: string): Set<string> {
    if (!email) return new Set()
    return new Set(this.store.all(`SELECT DISTINCT json_extract(answers.task, '$.id') AS id FROM answers JOIN attempts ON attempts.id = answers.attempt_id
      WHERE attempts.email = ? AND attempts.id <> ?`, email, attemptId).map(row => String(row.id)))
  }

  /** Chooses the next task. Returns false when the test is complete. */
  private advance(state: State, email: string, attemptId: string): boolean {
    const seen = this.seen(email, attemptId)
    let id: string | undefined
    if (!state.plan.length) {
      const responses = this.responses(state)
      id = nextItem({ responses, pool: this.pool(), seen, limits, rng: Math.random })?.id
      if (!id) state.plan = this.planOpen(responses, seen)
    }
    id ??= state.plan[state.openDone]
    if (!id) return false
    const task = this.taskFor(id, state)
    state.current = { id, expiresAt: Date.now() + task.seconds * 1000 * state.extraTime }
    return true
  }
  private planOpen(responses: EngineResponse[], seen: ReadonlySet<string>): string[] {
    const abilities = Object.values(estimate(responses))
    const level = levels.indexOf(toLevel(abilities.reduce((sum, ability) => sum + ability.theta, 0) / abilities.length))
    const chosen: OpenItem[] = []
    const choose = (format: OpenItem['format']) => {
      const suitable = open.filter(item => item.format === format && levels.indexOf(item.from) <= level && level <= levels.indexOf(item.to)
        && !chosen.some(other => other.topic === item.topic))
      const fresh = suitable.filter(item => !seen.has(item.id))
      const options = fresh.length ? fresh : suitable.length ? suitable : open.filter(item => item.format === format)
      chosen.push(options[Math.floor(Math.random() * options.length)])
    }
    for (const format of ['photo-writing', 'open-writing', 'photo-speaking', 'extended-speaking', 'scenario'] as const) choose(format)
    return chosen.map(item => item.id)
  }
  private taskFor(id: string, state: State): Task {
    const openItem = openById.get(id)
    return openItem ? presentOpen(openItem) : present(this.item(id), state.seed)
  }

  private snapshot(row: Row): Attempt {
    const state = this.stateOf(row)
    const status = row.status as AttemptStatus
    const done = state.objective.length + state.openDone
    const base = { id: String(row.id), status, position: done + 1, total: (state.plan.length ? state.objective.length : limits.max) + openCount, expiresAt: state.expiresAt, now: Date.now() }
    if (status === 'active') return { ...base, task: this.taskFor(state.current.id, state), taskExpiresAt: Math.min(state.current.expiresAt, state.expiresAt) }
    return row.report ? { ...base, report: JSON.parse(String(row.report)) } : base
  }

  private finish(id: string, reason: string | null) {
    const answered = Number(this.store.get('SELECT count(*) AS total FROM answers WHERE attempt_id = ?', id)?.total)
    this.store.run(`UPDATE attempts SET status = ?, reason = ?, finished_at = ? WHERE id = ? AND status = 'active'`, answered ? 'grading' : 'interrupted', reason, Date.now(), id)
    void this.gradeQueue()
  }

  sweep() {
    const now = Date.now()
    for (const row of this.store.all(`SELECT id, state FROM attempts WHERE status = 'active'`)) {
      const expired = !row.state || this.stateOf(row).expiresAt + grace < now
      if (!row.state) this.store.run(`UPDATE attempts SET status = 'interrupted', reason = 'server-restarted', finished_at = ? WHERE id = ?`, now, String(row.id))
      else if (expired) this.finish(String(row.id), 'expired')
    }
    // Recordings and snapshots are the most sensitive data, so they go first.
    const media = now - mediaRetentionDays * day
    this.store.run('UPDATE events SET photo = NULL WHERE photo IS NOT NULL AND at <= ?', media)
    this.store.run(`UPDATE answers SET value = NULL WHERE value IS NOT NULL AND json_extract(task, '$.kind') = 'speaking'
      AND attempt_id IN (SELECT id FROM attempts WHERE finished_at <= ?)`, media)
    const old = now - reportRetentionDays * day
    this.store.run(`DELETE FROM attempts WHERE status IN ('completed', 'interrupted') AND finished_at <= ?`, old)
    this.store.run('DELETE FROM invitations WHERE expires_at <= ? AND id NOT IN (SELECT invitation_id FROM attempts WHERE invitation_id IS NOT NULL)', old)
    this.store.run('DELETE FROM emails WHERE created_at <= ?', old)
    this.store.run('DELETE FROM sessions WHERE expires_at <= ?', now)
  }

  private async gradeQueue() {
    if (this.grading) return
    this.grading = true
    try {
      for (;;) {
        const row = !this.stopped && this.store.get(`SELECT * FROM attempts WHERE status = 'grading' ORDER BY finished_at LIMIT 1`)
        if (!row) return
        try { await this.gradeAttempt(row) } catch (error) {
          // One broken record must not hold up everybody else. The teacher can start scoring again.
          this.logger.error('Scoring failed: ' + (error instanceof Error ? error.message : 'unknown error'))
          this.store.run(`UPDATE attempts SET status = 'interrupted', reason = 'scoring-failed' WHERE id = ? AND status = 'grading'`, String(row.id))
        }
      }
    } catch (error) {
      this.logger.error('Scoring stopped: ' + (error instanceof Error ? error.message : 'unknown error'))
    } finally { this.grading = false }
  }

  private async gradeAttempt(row: Row) {
    const id = String(row.id)
    const state = this.stateOf(row)
    const answers = this.store.all('SELECT task, value FROM answers WHERE attempt_id = ? ORDER BY position', id)
      .map(answer => ({ task: JSON.parse(String(answer.task)) as Task, value: answer.value ? JSON.parse(this.store.vault.open(answer.value as Uint8Array)) as Answer : null }))
    const mistakes: Mistake[] = []
    for (const { task, value } of answers) {
      const item = openById.get(task.id)
      if (!item) {
        const source = this.item(task.id)
        const { credit, given, correct } = score(source, state.seed, value)
        const passage = task.passage ?? ''
        if (credit < 1) mistakes.push({ taskId: task.id, skill: task.skill, format: task.format, given, correct, explanation: source.why,
          prompt: task.kind === 'choice' && passage.includes('___') || task.format === 'correction' ? passage : task.prompt })
      } else if (!state.grades[item.id]) {
        const grade = await this.gradeOpen(item, value)
        // The teacher may have deleted or revoked the attempt while the model was working.
        if (this.stopped || this.store.get('SELECT status FROM attempts WHERE id = ?', id)?.status !== 'grading') return
        state.grades[item.id] = grade
        this.save(id, state)
      }
    }
    const report = buildReport({ responses: this.responses(state), mistakes, open: Object.values(state.grades), plannedOpen: openCount, finished: row.reason === null })
    const token = newToken()
    this.store.transaction(() => {
      this.store.run(`UPDATE attempts SET status = 'completed', report = ?, report_digest = ? WHERE id = ?`, JSON.stringify(report), digest(token), id)
      this.notify(row, report, token)
    })
    void this.mailer.flush()
  }

  private notify(row: Row, report: Report, token: string) {
    const id = String(row.id)
    const candidate = String(row.candidate)
    const email = String(row.email)
    if (email) this.mailer.queue('student-report', studentReport(email, candidate, report, `${config.publicUrl}/report/#t=${token}`), id)
    if (config.teacherEmail) {
      const events = this.store.all(`SELECT kind, count(*) AS total FROM events WHERE attempt_id = ? AND decision <> 'dismissed' GROUP BY kind`, id)
        .map((event): [EventKind, number] => [event.kind as EventKind, Number(event.total)])
      this.mailer.queue('teacher-report', teacherReport(config.teacherEmail, { candidate, email, finishedAt: Number(row.finished_at), report, events,
        link: `${config.publicUrl}/review/#attempt=${id}` }), id)
    }
  }

  private async gradeOpen(item: OpenItem, value: Answer): Promise<OpenResult> {
    const base: OpenResult = { taskId: item.id, skill: item.skill, prompt: item.prompt, criteria: {}, level: null, position: null, feedback: '', corrections: [], flags: [] }
    if (value === null) return { ...base, reason: 'insufficient' }
    const payload = { skill: item.skill, prompt: item.prompt, context: item.context, ...(typeof value === 'string' ? { sample: value } : value as VoiceAnswer) }
    for (let tries = 0; tries < 30 && !this.stopped; tries += 1) {
      try {
        const response = await fetch(config.graderUrl + '/grade', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(300_000) })
        if (response.ok) return { ...base, ...readGrade(await response.json()) }
        // Busy is temporary. Anything else will not improve by asking again.
        if (response.status !== 503) break
      } catch { if (tries >= 2) break }
      await new Promise(resolve => setTimeout(resolve, 4_000).unref())
    }
    return { ...base, reason: 'unavailable' }
  }
}

const isLevel = (value: unknown) => levels.find(level => level === value)
const shortText = (value: unknown, limit: number) => typeof value === 'string' ? value.slice(0, limit) : ''
/** The grader wraps a language model, so its output is validated field by field. */
export function readGrade(value: unknown): Partial<OpenResult> {
  if (!isRecord(value)) return { reason: 'unavailable' }
  const position = typeof value.position === 'number' && value.position >= 0 && value.position <= 5 ? value.position : null
  const level = isLevel(value.level) ?? null
  return {
    level: position === null ? null : level, position: level ? position : null,
    criteria: Object.fromEntries(criteria.flatMap(name => {
      const rated = isRecord(value.criteria) ? isLevel(value.criteria[name]) : undefined
      return rated ? [[name, rated]] : []
    })),
    feedback: shortText(value.feedback, 600), reason: shortText(value.reason, 40) || undefined,
    transcript: typeof value.transcript === 'string' ? value.transcript.slice(0, 2500) : undefined,
    flags: Array.isArray(value.flags) ? value.flags.filter(flag => typeof flag === 'string').slice(0, 6) : [],
    corrections: Array.isArray(value.corrections) ? value.corrections.filter(isRecord).slice(0, 4).map(entry => ({
      quote: shortText(entry.quote, 200), correction: shortText(entry.correction, 240), explanation: shortText(entry.explanation, 300) })) : [],
  }
}
