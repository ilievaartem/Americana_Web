import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { load, rightAnswer } from './helpers.mjs'

const graded = []
const grader = createServer((request, response) => {
  let body = ''
  request.on('data', chunk => { body += chunk }).on('end', () => {
    graded.push(JSON.parse(body))
    response.end(JSON.stringify({ criteria: { task: 'B1', grammar: 'B2', vocabulary: 'nonsense' }, level: 'B1', position: 2.2, feedback: 'Добре.', flags: [], transcript: 'hello',
      corrections: [{ quote: 'he go', correction: 'he goes', explanation: 'Третя особа.' }] }))
  })
}).listen(0)
await new Promise(resolve => grader.once('listening', resolve))
process.env.ASSESSMENT_GRADER_URL = 'http://127.0.0.1:' + grader.address().port

const { Database } = await load('api/database')
const { Mailer } = await load('api/mailer')
const { Invitations } = await load('api/invitations')
const { Attempts, readGrade } = await load('api/attempts')
const { Review, similarity } = await load('api/review')
const { bank } = await load('api/bank/index')
const { shuffled } = await load('api/items')
const { Vault } = await load('api/crypto')

const store = new Database()
const mailer = new Mailer(store)
const invitations = new Invitations(store, mailer)
const attempts = new Attempts(store, invitations, mailer)
const review = new Review(store)
after(() => { attempts.onModuleDestroy(); mailer.onModuleDestroy(); store.onModuleDestroy(); grader.close() })

const status = code => error => error.getStatus?.() === code
const tokenOf = link => link.split('#invite=')[1]
const invite = (body = {}) => { const { invitation, link } = invitations.create({ candidate: 'Test Student', email: 'student@example.test', ...body }); return { invitation, token: tokenOf(link) } }
const begin = (token, extra = {}) => attempts.start({ token, consent: true, cameraReady: true, ...extra })
const messages = kind => store.all('SELECT message FROM emails WHERE kind = ? ORDER BY created_at, rowid', kind).map(row => JSON.parse(store.vault.open(row.message)))
const wav = { audioBase64: Buffer.concat([Buffer.from('RIFF0000WAVE'), Buffer.alloc(60)]).toString('base64'), mimeType: 'audio/wav' }
const until = async check => { for (let i = 0; i < 200; i += 1) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 20)) } assert.fail('Timed out') }
function reply(attempt) {
  const item = bank.find(entry => entry.id === attempt.task.id)
  if (!item) return attempt.task.kind === 'speaking' ? wav : 'I think that this is a good idea because it helps people.'
  const seed = JSON.parse(store.get('SELECT state FROM attempts WHERE id = ?', attempt.id).state).seed
  return rightAnswer(item, seed, shuffled)
}
function finish(attempt) {
  const { key } = attempt
  const tasks = []
  while (attempt.status === 'active') {
    tasks.push(attempt.task)
    attempt = attempts.answer(attempt.id, key, { taskId: attempt.task.id, value: reply(attempt) })
  }
  return { attempt, tasks }
}

test('starting needs consent, a camera and a valid token', () => {
  const { token } = invite()
  assert.throws(() => attempts.start({ token }), status(400))
  assert.throws(() => attempts.start({ token, consent: true }), status(400))
  assert.throws(() => begin('x'.repeat(32)), status(401))
  assert.equal(begin(token).status, 'active')
})

test('a full attempt is scored, reported and emailed to both sides', async () => {
  const { token, invitation } = invite({ email: 'full@example.test' })
  const started = begin(token)
  const { key } = started
  const { attempt, tasks } = finish(started)
  assert.equal(attempt.status, 'grading')
  assert.deepEqual(tasks.slice(-5).map(task => task.format), ['photo-writing', 'open-writing', 'photo-speaking', 'extended-speaking', 'scenario'])
  await until(() => attempts.get(attempt.id, key).status === 'completed')
  const { report } = attempts.get(attempt.id, key)
  assert.equal(report.basis, 'complete')
  assert.equal(report.mistakes.length, 0)
  assert.deepEqual(report.open[0].criteria, { task: 'B1', grammar: 'B2' })
  assert.equal(graded.length, 5)
  assert.ok(graded.every(entry => !JSON.stringify(entry).includes('full@example.test')), 'the model never receives identity')

  const [student] = messages('student-report').filter(message => message.to === 'full@example.test')
  const teacher = messages('teacher-report').at(-1)
  assert.match(student.text, /he go → he goes/)
  assert.equal(teacher.to, 'teacher@example.test')
  assert.match(teacher.text, new RegExp('/review/#attempt=' + attempt.id))
  assert.ok(!('attachments' in teacher))
  const secret = student.text.match(/\/report\/#t=([\w-]{32})/)[1]
  assert.ok(!teacher.text.includes(secret))
  assert.equal(attempts.report(secret).report.level, report.level)
  assert.equal(invitations.list().find(item => item.id === invitation.id).state, 'completed')
  assert.throws(() => begin(token), status(410))

  const detail = review.detail(attempt.id)
  assert.equal(detail.answers.length, tasks.length)
  assert.ok(detail.answers.at(-1).audio && detail.answers.at(-1).value === null)
  assert.equal(review.recording(attempt.id, tasks.length - 1).bytes.toString('ascii', 0, 4), 'RIFF')

  attempts.erase(secret)
  assert.throws(() => review.detail(attempt.id), status(404))
  assert.equal(store.get('SELECT count(*) AS n FROM answers WHERE attempt_id = ?', attempt.id).n, 0)
  assert.equal(store.get('SELECT count(*) AS n FROM emails WHERE attempt_id = ?', attempt.id).n, 0)
})

test('answers are idempotent, ordered and bound to the attempt key', () => {
  const { token } = invite()
  const started = begin(token)
  const { id, key, task } = started
  assert.throws(() => attempts.get(id, 'y'.repeat(32)), status(401))
  assert.throws(() => attempts.answer(id, key, { taskId: 'other', value: 1 }), status(409))
  const first = attempts.answer(id, key, { taskId: task.id, value: null })
  assert.equal(attempts.answer(id, key, { taskId: task.id, value: null }).task.id, first.task.id)
  assert.equal(first.position, 2)
})

test('opening the link again resumes the same task and signs out the old window', () => {
  const { token } = invite()
  const started = begin(token)
  const resumed = begin(token)
  assert.equal(resumed.id, started.id)
  assert.equal(resumed.task.id, started.task.id)
  assert.throws(() => attempts.get(started.id, started.key), status(401))
  assert.equal(review.detail(started.id).events[0].kind, 'resumed')
})

test('a late answer counts as skipped and an expired test is closed', async () => {
  const { token } = invite()
  const { id, key, task } = begin(token)
  const change = part => { const row = JSON.parse(store.get('SELECT state FROM attempts WHERE id = ?', id).state); store.run('UPDATE attempts SET state = ? WHERE id = ?', JSON.stringify({ ...row, ...part }), id) }
  change({ current: { id: task.id, expiresAt: Date.now() - 60_000 } })
  attempts.answer(id, key, { taskId: task.id, value: 0 })
  assert.equal(review.detail(id).answers[0].value, null)
  change({ expiresAt: Date.now() - 60_000 })
  attempts.sweep()
  await until(() => attempts.get(id, key).status === 'completed')
  assert.equal(attempts.get(id, key).report.basis, 'partial')
})

test('extra time stretches the limits', () => {
  const { token } = invite({ settings: { extraTime: 2, camera: false } })
  const started = attempts.start({ token, consent: true })
  assert.ok(Math.abs(started.taskExpiresAt - Date.now() - started.task.seconds * 2000) < 1500)
  assert.throws(() => attempts.event(started.id, started.key, { kind: 'phone' }), status(400), 'no camera events without a camera')
})

test('revoked, expired and resent invitations stop working', () => {
  const one = invite()
  const started = begin(one.token)
  attempts.cancel(invitations.revoke(one.invitation.id))
  assert.throws(() => begin(one.token), status(410))
  assert.throws(() => attempts.get(started.id, started.key), status(401))
  const two = invite()
  const fresh = tokenOf(invitations.resend(two.invitation.id, true).link)
  assert.throws(() => begin(two.token), status(401))
  assert.equal(messages('invitation').at(-1).to, 'student@example.test')
  store.run('UPDATE invitations SET expires_at = 1 WHERE id = ?', two.invitation.id)
  assert.throws(() => begin(fresh), status(410))
  assert.equal(invitations.view(fresh).state, 'expired')
})

test('email verification: hint only, wrong codes limited, address fixed by the teacher', () => {
  const { token } = invite({ settings: { verifyEmail: true } })
  assert.equal(invitations.view(token).emailHint, 's•••@example.test')
  assert.throws(() => begin(token), status(400))
  invitations.sendCode(token, 'attacker@example.test')
  const message = messages('code').at(-1)
  assert.equal(message.to, 'student@example.test')
  const code = message.text.match(/\b\d{6}\b/)[0]
  const wrong = code === '000000' ? '000001' : '000000'
  for (let i = 0; i < 5; i += 1) assert.throws(() => invitations.verify(token, wrong), status(401))
  assert.throws(() => invitations.verify(token, code), status(410))
  invitations.sendCode(token)
  invitations.verify(token, messages('code').at(-1).text.match(/\b\d{6}\b/)[0])
  assert.equal(begin(token).status, 'active')
})

test('a mistyped address can be corrected before it is confirmed', () => {
  const { token } = invite({ email: '', settings: { verifyEmail: true } })
  const codeOf = () => messages('code').at(-1).text.match(/\b\d{6}\b/)[0]
  invitations.sendCode(token, 'typo@example.test')
  assert.throws(() => invitations.verify(token, codeOf(), 'other@example.test'), status(401))
  invitations.sendCode(token, 'right@example.test')
  invitations.verify(token, codeOf(), 'right@example.test')
  assert.equal(invitations.view(token).emailHint, 'r•••@example.test')
})

test('an attempt that cannot be scored does not block the next one', async () => {
  const first = begin(invite().token)
  const second = attempts.answer(first.id, first.key, { taskId: first.task.id, value: null })
  store.run('UPDATE answers SET value = ? WHERE attempt_id = ?', Buffer.from('damaged'), first.id)
  const broken = finish({ ...second, key: first.key }).attempt
  const started = begin(invite().token)
  const next = finish(started).attempt
  await until(() => attempts.get(next.id, started.key).status === 'completed')
  assert.equal(store.get('SELECT reason FROM attempts WHERE id = ?', broken.id).reason, 'scoring-failed')
})

test('events are validated, photos are limited and encrypted, decisions are the teacher’s', () => {
  const { token } = invite()
  const { id, key } = begin(token)
  const photo = '/9j/' + 'A'.repeat(400)
  for (const bad of [{ kind: 'cheating' }, { kind: 'resumed' }, { kind: 'clipboard', detail: '<b>' }, { kind: 'phone', confidence: 5 }, { kind: 'tab-hidden', photo }, { kind: 'phone', photo: 'iVBORw0KGgo=' }, { kind: 'phone', durationMs: -1 }]) {
    assert.throws(() => attempts.event(id, key, bad), status(400), JSON.stringify(bad).slice(0, 60))
  }
  for (let i = 0; i < 14; i += 1) attempts.event(id, key, { kind: 'phone', durationMs: 2000, confidence: .7, photo })
  const { events } = review.detail(id)
  assert.equal(events.filter(event => event.hasPhoto).length, 12)
  assert.ok(!Buffer.from(store.get('SELECT photo FROM events WHERE id = ?', events[0].id).photo).toString('latin1').includes('AAAA'))
  assert.equal(review.photo(events[0].id).toString('base64'), photo)
  review.decide(events[0].id, 'dismissed')
  assert.equal(review.attempts().find(item => item.id === id).eventCount, 13)
  assert.throws(() => review.decide(events[0].id, 'cheater'), status(400))
})

test('an early end without answers gives no report', () => {
  const { token } = invite()
  const { id, key } = begin(token)
  assert.equal(attempts.end(id, key).status, 'interrupted')
})

test('retention removes media first and everything later', async () => {
  const { token } = invite({ email: 'old@example.test' })
  const started = begin(token)
  const { attempt } = finish(started)
  await until(() => attempts.get(attempt.id, started.key).status === 'completed')
  store.run('UPDATE attempts SET finished_at = ? WHERE id = ?', Date.now() - 15 * 86_400_000, attempt.id)
  attempts.sweep()
  assert.throws(() => review.recording(attempt.id, review.detail(attempt.id).answers.length - 1), status(404))
  assert.ok(review.detail(attempt.id).report)
  store.run('UPDATE attempts SET finished_at = ? WHERE id = ?', Date.now() - 31 * 86_400_000, attempt.id)
  attempts.sweep()
  assert.throws(() => review.detail(attempt.id), status(404))
})

test('teacher sessions', () => {
  assert.throws(() => review.signIn('wrong'), status(401))
  const token = review.signIn(process.env.ASSESSMENT_REVIEW_KEY)
  review.authorize(token)
  review.signOut(token)
  assert.throws(() => review.authorize(token), status(401))
})

test('generated questions need passed checks and a person', () => {
  const item = { id: 'gen-1', skill: 'grammar', level: 'B1', topic: 't', passage: 'a ___', prompt: 'p', options: ['a', 'b', 'c', 'd'], explanation: 'e', checks: [{ name: 'x', passed: false, detail: '' }], status: 'draft', createdAt: 1 }
  const add = (id, passed) => store.run('INSERT INTO items (id, payload, created_at) VALUES (?, ?, 1)', id, JSON.stringify({ ...item, id, checks: [{ ...item.checks[0], passed }] }))
  add('gen-bad', false)
  add('gen-good', true)
  assert.throws(() => review.decideItem('gen-bad', 'approved'), status(409))
  review.decideItem('gen-good', 'approved')
  assert.equal(review.items().find(entry => entry.id === 'gen-good').status, 'approved')
  assert.equal(similarity('the cat sat on the mat', 'The cat sat on the mat!'), 1)
  assert.ok(similarity('the cat sat on the mat', 'a dog ran in a park today') < .1)
})

test('model output is validated field by field', () => {
  assert.equal(readGrade('text').reason, 'unavailable')
  const grade = readGrade({ level: 'Z9', position: 99, criteria: { grammar: 'C2', evil: 'C2' }, corrections: 'no', flags: [1, 'off-topic'], feedback: 'x'.repeat(5000) })
  assert.deepEqual([grade.level, grade.position, grade.criteria, grade.corrections, grade.flags, grade.feedback.length], [null, null, { grammar: 'C2' }, [], ['off-topic'], 600])
})

test('names cannot inject HTML or headers into email', () => {
  invitations.create({ candidate: '<img src=x>\r\nBcc: a@b.c', email: 'x@example.test', send: true })
  const message = messages('invitation').at(-1)
  assert.ok(!message.html.includes('<img'))
  assert.ok(!/[\r\n]/.test(message.subject))
  assert.throws(() => invitations.create({ email: 'a@example.test\r\nBcc: b@example.test' }), status(400))
  assert.throws(() => invitations.create({ email: 'a@example.test,b@example.test' }), status(400))
})

test('sealed data cannot be read with another key or after tampering', () => {
  const sealed = new Vault('a'.repeat(32)).seal('secret')
  assert.throws(() => new Vault('b'.repeat(32)).open(sealed))
  sealed[sealed.length - 1] ^= 1
  assert.throws(() => new Vault('a'.repeat(32)).open(sealed))
})

test('a version 1 database is upgraded without losing records', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'assessment-'))
  const file = join(folder, 'old.sqlite')
  const old = new DatabaseSync(file)
  old.exec(`CREATE TABLE invitations (digest BLOB PRIMARY KEY, candidate TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE attempts (id TEXT PRIMARY KEY, candidate TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER, status TEXT NOT NULL DEFAULT 'active', reason TEXT, result TEXT);
    CREATE TABLE answers (attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE, position INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (attempt_id, position));
    CREATE TABLE events (id INTEGER PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE, at INTEGER NOT NULL, position INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL, photo TEXT);
    INSERT INTO attempts VALUES ('one', 'Old Student', 1, 2, 'completed', NULL, '{"level":"B1"}');
    INSERT INTO invitations VALUES (x'01', 'Waiting', 99);
    INSERT INTO answers VALUES ('one', 0, '{"task":{"id":"q","prompt":"P","skill":"reading","kind":"choice","options":["a"]},"value":0,"credit":1}');
    INSERT INTO events VALUES (1, 'one', 5, 1, 'gaze', 'sideways', '/9j/AAAA');`)
  old.close()
  const { config } = await load('api/config')
  const before = config.database
  config.database = file
  const upgraded = new Database()
  config.database = before
  const reviewer = new Review(upgraded)
  const detail = reviewer.detail('one')
  assert.equal(detail.level, 'B1')
  assert.equal(detail.answers[0].value, 0)
  assert.equal(detail.events[0].kind, 'looked-away')
  assert.equal(reviewer.photo(1).toString('base64'), '/9j/AAAA')
  assert.equal(upgraded.get('SELECT candidate FROM invitations').candidate, 'Waiting')
  assert.equal(upgraded.get('PRAGMA user_version').user_version, 2)
  assert.deepEqual(upgraded.all('PRAGMA foreign_key_check'), [])
  upgraded.onModuleDestroy()
  rmSync(folder, { recursive: true, force: true })
})
