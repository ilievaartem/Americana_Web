import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  maxGazePhotos,
  reviewRetentionDays,
  type ReviewDetail,
  type ReviewEvent,
  type ReviewedAnswer,
  type ReviewSummary,
  type Result,
} from '../shared/assessment'

const day = 86_400_000
const maxRecords = 250
const maxEvents = 80
const hash = (value: string) => createHash('sha256').update(value).digest()
const summaryColumns = `id, candidate, started_at AS startedAt, finished_at AS finishedAt, status, reason,
  (SELECT count(*) FROM answers WHERE attempt_id = attempts.id) AS answerCount`

@Injectable()
export class ReviewStore {
  private readonly db: DatabaseSync
  private readonly reviewerKey = process.env.ASSESSMENT_REVIEW_KEY?.trim() ?? ''

  constructor() {
    const path = process.env.ASSESSMENT_REVIEW_DB || ':memory:'
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS invitations (digest BLOB PRIMARY KEY, candidate TEXT NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS attempts (
        id TEXT PRIMARY KEY, candidate TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER,
        status TEXT NOT NULL DEFAULT 'active', reason TEXT, result TEXT
      );
      CREATE TABLE IF NOT EXISTS answers (
        attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
        position INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (attempt_id, position)
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
        at INTEGER NOT NULL, position INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL, photo TEXT
      );
      CREATE INDEX IF NOT EXISTS events_attempt ON events(attempt_id);
    `)
    this.db.prepare("UPDATE attempts SET status = 'interrupted', reason = 'server-restarted', finished_at = ? WHERE status = 'active'").run(Date.now())
    this.cleanup()
  }

  authorize(authorization?: string) {
    if (this.reviewerKey.length < 24) throw new ServiceUnavailableException('Reviewer access is not configured')
    if (!authorization?.startsWith('Bearer ') || !timingSafeEqual(hash(authorization.slice(7)), hash(this.reviewerKey))) {
      throw new UnauthorizedException('Reviewer access required')
    }
  }

  invite(candidate: unknown) {
    if (typeof candidate !== 'string' || !candidate.trim() || candidate.trim().length > 100) {
      throw new BadRequestException('Enter a participant name or ID')
    }
    this.cleanup()
    if (Number(this.db.prepare('SELECT count(*) AS total FROM invitations').get()?.total) >= maxRecords) {
      throw new ServiceUnavailableException('Invitation limit reached')
    }
    const code = randomBytes(18).toString('base64url')
    const expiresAt = Date.now() + 7 * day
    this.db.prepare('INSERT INTO invitations VALUES (?, ?, ?)').run(hash(code), candidate.trim(), expiresAt)
    return { code, expiresAt }
  }

  start(id: string, rawCode: unknown, now: number) {
    if (typeof rawCode !== 'string' || !/^[\w-]{24}$/.test(rawCode.trim())) {
      throw new UnauthorizedException('A valid invitation is required')
    }
    if (Number(this.db.prepare('SELECT count(*) AS total FROM attempts').get()?.total) >= maxRecords) {
      throw new ServiceUnavailableException('Attempt archive is full')
    }
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const key = hash(rawCode.trim())
      const row = this.db.prepare('DELETE FROM invitations WHERE digest = ? AND expires_at > ? RETURNING candidate').get(key, now)
      if (!row || typeof row.candidate !== 'string') throw new UnauthorizedException('Invitation has expired or was already used')
      this.db.prepare('INSERT INTO attempts (id, candidate, started_at) VALUES (?, ?, ?)').run(id, row.candidate, now)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  answer(id: string, position: number, entry: ReviewedAnswer, result?: Result) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare('INSERT INTO answers VALUES (?, ?, ?)').run(id, position, JSON.stringify(entry))
      if (result) {
        this.db.prepare("UPDATE attempts SET status = 'completed', finished_at = ?, result = ? WHERE id = ?").run(Date.now(), JSON.stringify(result), id)
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  interrupt(id: string, reason: NonNullable<ReviewSummary['reason']>) {
    this.db.prepare("UPDATE attempts SET status = 'interrupted', finished_at = ?, reason = ? WHERE id = ? AND status = 'active'").run(Date.now(), reason, id)
  }

  event(id: string, event: ReviewEvent) {
    const totals = this.db.prepare('SELECT count(*) AS total, count(photo) AS photos FROM events WHERE attempt_id = ?').get(id)
    if (Number(totals?.total) >= maxEvents) return
    const photo = Number(totals?.photos) < maxGazePhotos ? event.photo ?? null : null
    this.db.prepare('INSERT INTO events (attempt_id, at, position, kind, detail, photo) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, event.at, event.position, event.kind, event.detail, photo)
  }

  list() {
    return this.db.prepare(`SELECT ${summaryColumns} FROM attempts ORDER BY started_at DESC`).all() as ReviewSummary[]
  }

  detail(id: string): ReviewDetail {
    const row = this.db.prepare(`SELECT ${summaryColumns}, result FROM attempts WHERE id = ?`).get(id)
    if (!row) throw new NotFoundException('Attempt not found')
    const { result, ...summary } = row
    const answers = this.db.prepare('SELECT payload FROM answers WHERE attempt_id = ? ORDER BY position').all(id)
      .map(entry => JSON.parse(String(entry.payload)) as ReviewedAnswer)
    const events = this.db.prepare('SELECT at, position, kind, detail, photo FROM events WHERE attempt_id = ? ORDER BY id').all(id)
      .map(entry => ({ ...entry, photo: entry.photo ?? undefined })) as ReviewEvent[]
    return { ...summary as ReviewSummary, result: typeof result === 'string' ? JSON.parse(result) : null, answers, events }
  }

  delete(id: string) {
    if (!this.db.prepare("DELETE FROM attempts WHERE id = ? AND status <> 'active'").run(id).changes) {
      throw new NotFoundException('Finished attempt not found')
    }
  }

  cleanup() {
    const now = Date.now()
    this.db.prepare('DELETE FROM invitations WHERE expires_at <= ?').run(now)
    this.db.prepare("DELETE FROM attempts WHERE status <> 'active' AND finished_at <= ?").run(now - reviewRetentionDays * day)
  }
}
