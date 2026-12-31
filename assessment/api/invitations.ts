import { BadRequestException, ConflictException, GoneException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common'
import { randomInt, randomUUID } from 'node:crypto'
import { extraTimeOptions, type Invitation, type InvitationSettings, type InvitationState, type InvitationView } from '../shared/assessment'
import { config } from './config'
import { digest, isToken, newToken, sameSecret } from './crypto'
import { Database } from './database'
import { Mailer } from './mailer'

const day = 86_400_000
const emailPattern = /^[^\s@<>"',;:\\]{1,64}@[^\s@<>"',;:\\]+\.[^\s@<>"',;:\\]{2,}$/
export const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
export function readEmail(value: unknown): string {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string' || value.length > 254 || !emailPattern.test(value.trim())) throw new BadRequestException('Invalid email')
  return value.trim().toLowerCase()
}
function readSettings(value: unknown): InvitationSettings {
  const settings = isRecord(value) ? value : {}
  const extraTime = extraTimeOptions.find(option => option === (settings.extraTime ?? 1))
  if (!extraTime) throw new BadRequestException('Invalid time setting')
  return { extraTime, verifyEmail: settings.verifyEmail === true, camera: settings.camera !== false }
}

const columns = `invitations.*, attempts.id AS attempt_id, attempts.status AS attempt_status`
const joined = 'FROM invitations LEFT JOIN attempts ON attempts.invitation_id = invitations.id'
type Row = Record<string, unknown>
function state(row: Row): InvitationState {
  if (row.revoked_at !== null) return 'revoked'
  if (row.attempt_status === 'completed' || row.attempt_status === 'interrupted') return 'completed'
  if (row.attempt_status) return 'started'
  return Number(row.expires_at) <= Date.now() ? 'expired' : 'pending'
}
const settingsOf = (row: Row) => JSON.parse(String(row.settings)) as InvitationSettings

@Injectable()
export class Invitations {
  constructor(private readonly store: Database, private readonly mailer: Mailer) {}

  create(body: unknown): { invitation: Invitation; link: string } {
    if (!isRecord(body)) throw new BadRequestException('Invalid invitation')
    const candidate = typeof body.candidate === 'string' ? body.candidate.trim() : ''
    if (candidate.length > 100) throw new BadRequestException('Name is too long')
    const email = readEmail(body.email)
    const days = body.days ?? 7
    if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 30) throw new BadRequestException('Invalid expiry')
    const settings = readSettings(body.settings)
    const token = newToken()
    const id = randomUUID()
    this.store.run('INSERT INTO invitations (id, digest, candidate, email, settings, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, digest(token), candidate, email, JSON.stringify(settings), Date.now(), Date.now() + days * day)
    if (body.send === true) this.send(id, token)
    return { invitation: this.one(id), link: this.link(token) }
  }

  list(): Invitation[] {
    return this.store.all(`SELECT ${columns} ${joined} ORDER BY invitations.created_at DESC LIMIT 500`).map(row => this.toInvitation(row))
  }

  /** The token is stored only as a digest, so resending always issues a new link and cancels the old one. */
  resend(id: string, send: boolean): { invitation: Invitation; link: string } {
    const row = this.row(id)
    if (!['pending', 'expired'].includes(state(row))) throw new ConflictException('Only an unused invitation can be sent again')
    const token = newToken()
    const span = Number(row.expires_at) - Number(row.created_at)
    this.store.run('UPDATE invitations SET digest = ?, created_at = ?, expires_at = ? WHERE id = ?', digest(token), Date.now(), Date.now() + span, id)
    if (send) this.send(id, token)
    return { invitation: this.one(id), link: this.link(token) }
  }

  revoke(id: string): string | null {
    const row = this.row(id)
    if (['completed', 'revoked'].includes(state(row))) throw new ConflictException('Invitation is already closed')
    this.store.run('UPDATE invitations SET revoked_at = ? WHERE id = ?', Date.now(), id)
    return row.attempt_id ? String(row.attempt_id) : null
  }

  /** Only a pending or started invitation opens the test. Unknown and closed tokens look different on purpose: the holder needs to know what to ask for. */
  resolve(token: unknown) {
    if (!isToken(token)) throw new UnauthorizedException('Invalid invitation')
    const row = this.store.get(`SELECT ${columns} ${joined} WHERE invitations.digest = ?`, digest(token))
    if (!row) throw new UnauthorizedException('Invalid invitation')
    return { row, id: String(row.id), candidate: String(row.candidate), email: String(row.email), state: state(row), settings: settingsOf(row),
      attemptId: row.attempt_id ? String(row.attempt_id) : null, verified: Boolean(row.verified) }
  }

  view(token: unknown): InvitationView {
    const found = this.resolve(token)
    const [name, domain] = found.email.split('@')
    return { candidate: found.candidate, emailHint: domain ? `${name[0]}•••@${domain}` : '', needsEmail: !found.email,
      settings: found.settings, state: found.state, verified: found.verified, expiresAt: Number(found.row.expires_at) }
  }

  sendCode(token: unknown, email: unknown) {
    const found = this.open(token)
    // The address chosen by the teacher cannot be replaced by the link holder.
    const address = found.email || readEmail(email)
    if (!address) throw new BadRequestException('Email is required')
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    // The address is part of the digest and is saved only after the code is confirmed, so a typo can be corrected.
    this.store.run('UPDATE invitations SET code_digest = ?, code_expires = ?, code_tries = 0 WHERE id = ?',
      digest(found.id + address + code), Date.now() + 15 * 60_000, found.id)
    this.mailer.code(address, code)
  }

  verify(token: unknown, code: unknown, email: unknown) {
    const { row, id, email: known } = this.open(token)
    const address = known || readEmail(email)
    if (!row.code_digest || Number(row.code_expires) < Date.now() || Number(row.code_tries) >= 5) throw new GoneException('Request a new code')
    this.store.run('UPDATE invitations SET code_tries = code_tries + 1 WHERE id = ?', id)
    const expected = Buffer.from(row.code_digest as Uint8Array).toString('hex')
    if (typeof code !== 'string' || !sameSecret(digest(id + address + code.trim()).toString('hex'), expected)) throw new UnauthorizedException('Wrong code')
    this.store.run('UPDATE invitations SET verified = 1, email = ?, code_digest = NULL WHERE id = ?', address, id)
  }

  open(token: unknown) {
    const found = this.resolve(token)
    if (found.state !== 'pending' && found.state !== 'started') throw new GoneException({ message: 'Invitation is closed', state: found.state })
    return found
  }

  private send(id: string, token: string) {
    const { email, candidate, expiresAt } = this.one(id)
    if (!email) throw new BadRequestException('Add an email address to send the invitation')
    this.mailer.invitation(email, candidate, this.link(token), expiresAt)
    this.store.run('UPDATE invitations SET sent_at = ? WHERE id = ?', Date.now(), id)
  }
  /** The token travels in the URL fragment, which browsers do not send to servers or put in Referer headers. */
  private link(token: string) { return `${config.publicUrl}/#invite=${token}` }
  private row(id: string) {
    const row = this.store.get(`SELECT ${columns} ${joined} WHERE invitations.id = ?`, id)
    if (!row) throw new NotFoundException('Invitation not found')
    return row
  }
  private one(id: string) { return this.toInvitation(this.row(id)) }
  private toInvitation(row: Row): Invitation {
    return { id: String(row.id), candidate: String(row.candidate), email: String(row.email), settings: settingsOf(row), state: state(row),
      createdAt: Number(row.created_at), expiresAt: Number(row.expires_at), sentAt: row.sent_at === null ? null : Number(row.sent_at),
      attemptId: row.attempt_id ? String(row.attempt_id) : null }
  }
}
