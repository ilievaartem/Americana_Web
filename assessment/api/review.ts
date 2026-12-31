import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { randomInt, randomUUID } from 'node:crypto'
import { eventDecisions, generatedFormats, levels, type Answer, type GeneratedItem, type ReviewDetail, type ReviewEvent, type ReviewSummary, type VoiceAnswer } from '../shared/assessment'
import { bank } from './bank'
import { config } from './config'
import { digest, isToken, newToken, sameSecret } from './crypto'
import { Database } from './database'
import { isRecord } from './invitations'

export const sessionHours = 8
type Row = Record<string, unknown>
const summary = `attempts.id, candidate, email, started_at, finished_at, status, reason, report, result,
  (SELECT count(*) FROM answers WHERE attempt_id = attempts.id) AS answers,
  (SELECT count(*) FROM events WHERE attempt_id = attempts.id AND decision <> 'dismissed') AS events`

function toSummary(row: Row): ReviewSummary {
  // Attempts finished before version 2 kept a smaller result object.
  const report = JSON.parse(String(row.report ?? row.result ?? 'null'))
  return { id: String(row.id), candidate: String(row.candidate), email: String(row.email), startedAt: Number(row.started_at),
    finishedAt: row.finished_at === null ? null : Number(row.finished_at), status: row.status as ReviewSummary['status'], reason: row.reason === null ? null : String(row.reason),
    answerCount: Number(row.answers), eventCount: Number(row.events), level: report?.level ?? null, score: report?.score ?? null }
}
const grams = (value: string) => {
  const words = value.toLowerCase().match(/[a-z']+/g) ?? []
  return new Set(words.length < 3 ? words : words.slice(2).map((word, index) => words[index] + ' ' + words[index + 1] + ' ' + word))
}
/** Jaccard overlap of word trigrams. */
export function similarity(first: string, second: string) {
  const [one, two] = [grams(first), grams(second)]
  const shared = [...one].filter(gram => two.has(gram)).length
  return shared / Math.max(1, one.size + two.size - shared)
}

@Injectable()
export class Review {
  constructor(private readonly store: Database) {}

  signIn(key: unknown): string {
    if (config.reviewKey.length < 24) throw new ServiceUnavailableException('Teacher access is not configured')
    if (typeof key !== 'string' || !sameSecret(key, config.reviewKey)) throw new UnauthorizedException('Wrong key')
    const token = newToken()
    this.store.run('INSERT INTO sessions VALUES (?, ?)', digest(token), Date.now() + sessionHours * 3_600_000)
    return token
  }
  signOut(token: unknown) { if (isToken(token)) this.store.run('DELETE FROM sessions WHERE digest = ?', digest(token)) }
  authorize(token: unknown) {
    if (!isToken(token) || !this.store.get('SELECT 1 FROM sessions WHERE digest = ? AND expires_at > ?', digest(token), Date.now())) throw new UnauthorizedException('Sign in first')
  }

  attempts(): ReviewSummary[] { return this.store.all(`SELECT ${summary} FROM attempts ORDER BY started_at DESC LIMIT 500`).map(toSummary) }

  detail(id: string): ReviewDetail {
    const row = this.store.get(`SELECT ${summary} FROM attempts WHERE id = ?`, id)
    if (!row) throw new NotFoundException('Attempt not found')
    const base = toSummary(row)
    return { ...base, report: row.report ? JSON.parse(String(row.report)) : null,
      answers: this.store.all('SELECT task, value, credit, correct FROM answers WHERE attempt_id = ? ORDER BY position', id).map(answer => {
        const value = answer.value ? JSON.parse(this.store.vault.open(answer.value as Uint8Array)) as Answer : null
        const audio = value !== null && typeof value === 'object' && !Array.isArray(value)
        return { task: JSON.parse(String(answer.task)), value: audio ? null : value, audio, credit: answer.credit === null ? undefined : Number(answer.credit), correct: answer.correct === null ? undefined : String(answer.correct) }
      }),
      events: this.store.all('SELECT id, at, position, kind, detail, duration, confidence, photo IS NOT NULL AS photo, decision FROM events WHERE attempt_id = ? ORDER BY id', id).map((event): ReviewEvent => ({
        id: Number(event.id), at: Number(event.at), position: Number(event.position), kind: event.kind as ReviewEvent['kind'], detail: event.detail as string | null,
        durationMs: event.duration as number | null, confidence: event.confidence as number | null, hasPhoto: Boolean(event.photo), decision: event.decision as ReviewEvent['decision'] })),
      history: base.email ? this.store.all(`SELECT ${summary} FROM attempts WHERE email = ? AND id <> ? AND status = 'completed' ORDER BY started_at DESC`, base.email, id).map(toSummary)
        .map(({ id: other, startedAt, level, score }) => ({ id: other, startedAt, level, score })) : [] }
  }

  photo(eventId: number): Buffer {
    const row = Number.isSafeInteger(eventId) && this.store.get('SELECT photo FROM events WHERE id = ?', eventId)
    if (!row || !row.photo) throw new NotFoundException('Snapshot not found')
    return Buffer.from(this.store.vault.open(row.photo as Uint8Array), 'base64')
  }
  recording(id: string, position: number): { mime: string; bytes: Buffer } {
    const row = Number.isSafeInteger(position) && this.store.get('SELECT value FROM answers WHERE attempt_id = ? AND position = ?', id, position)
    const value = row && row.value ? JSON.parse(this.store.vault.open(row.value as Uint8Array)) as VoiceAnswer : null
    if (!value?.audioBase64) throw new NotFoundException('Recording not found')
    return { mime: value.mimeType, bytes: Buffer.from(value.audioBase64, 'base64') }
  }
  decide(eventId: number, decision: unknown) {
    if (!eventDecisions.some(item => item === decision)) throw new BadRequestException('Invalid decision')
    if (!Number.isSafeInteger(eventId) || !this.store.run('UPDATE events SET decision = ? WHERE id = ?', String(decision), eventId)) throw new NotFoundException('Event not found')
  }
  assertFinished(id: string) {
    const row = this.store.get('SELECT status FROM attempts WHERE id = ?', id)
    if (!row) throw new NotFoundException('Attempt not found')
    if (row.status === 'active' || row.status === 'grading') throw new ConflictException('Revoke the invitation before deleting an open attempt')
  }
  mailStatus() {
    const count = (where: string) => Number(this.store.get(`SELECT count(*) AS total FROM emails WHERE ${where}`)?.total)
    return { configured: Boolean(config.mail.host), teacher: Boolean(config.teacherEmail), waiting: count('sent_at IS NULL AND tries < 6'), failed: count('sent_at IS NULL AND tries >= 6') }
  }

  items(): GeneratedItem[] {
    return this.store.all(`SELECT payload, status FROM items WHERE status <> 'rejected' ORDER BY status DESC, created_at DESC`).map(row => ({ ...JSON.parse(String(row.payload)), status: row.status }))
  }
  async generate(body: unknown): Promise<GeneratedItem> {
    const skill = isRecord(body) && generatedFormats.find(item => item === body.skill)
    const level = isRecord(body) && levels.find(item => item === body.level)
    const topic = isRecord(body) && typeof body.topic === 'string' ? body.topic.trim().slice(0, 80) : ''
    if (!skill || !level || !topic) throw new BadRequestException('Choose a skill, a level and a topic')
    let draft: Omit<GeneratedItem, 'id' | 'skill' | 'level' | 'topic' | 'status' | 'createdAt'>
    try {
      const response = await fetch(config.graderUrl + '/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skill, level, topic, seed: randomInt(1, 2 ** 31 - 1) }), signal: AbortSignal.timeout(240_000) })
      if (!response.ok) throw new Error()
      draft = await response.json()
    } catch { throw new ServiceUnavailableException('Question generator is unavailable') }
    const text = `${draft.passage} ${draft.prompt}`
    const others = [...bank.map(item => ({ id: item.id, text: `${'passage' in item ? item.passage ?? '' : ''} ${item.prompt}` })), ...this.items().map(item => ({ id: item.id, text: `${item.passage} ${item.prompt}` }))]
    const closest = others.map(other => ({ id: other.id, value: similarity(text, other.text) })).sort((a, b) => b.value - a.value)[0]
    const checks = [...draft.checks, { name: 'not a duplicate', passed: closest.value < .5, detail: `${Math.round(closest.value * 100)}% ${closest.id}` }]
    const item: GeneratedItem = { id: 'gen-' + randomUUID(), skill, level, topic, passage: draft.passage, prompt: draft.prompt, options: draft.options, explanation: draft.explanation, checks, status: 'draft', createdAt: Date.now() }
    this.store.run('INSERT INTO items (id, payload, created_at) VALUES (?, ?, ?)', item.id, JSON.stringify(item), item.createdAt)
    return item
  }
  /** Only a person can put a generated question into the test, and never one that failed a check. */
  decideItem(id: string, status: unknown) {
    const row = this.store.get('SELECT payload FROM items WHERE id = ?', id)
    if (!row) throw new NotFoundException('Question not found')
    if (status !== 'approved' && status !== 'rejected') throw new BadRequestException('Invalid decision')
    if (status === 'approved' && (JSON.parse(String(row.payload)) as GeneratedItem).checks.some(check => !check.passed)) throw new ConflictException('This question failed an automatic check')
    this.store.run('UPDATE items SET status = ? WHERE id = ?', status, id)
  }
}
