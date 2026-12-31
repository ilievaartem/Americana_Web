// Runs one complete attempt against a started stack with the real speech, language and mail services.
// Usage: ASSESSMENT_REVIEW_KEY=... node evals/live.mjs [site address] [Mailpit address]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const site = process.argv[2] ?? 'http://localhost:3100/english-assessment'
const mailpit = process.argv[3] ?? 'http://localhost:8025'
const email = `live-${Date.now()}@example.test`
const voice = readFileSync(resolve(import.meta.dirname, '../public/media/', process.env.LIVE_AUDIO ?? 'listen-a2.wav')).toString('base64')
const writing = 'I think this is a very nice place to spend a free afternoon. When I was younger, I used to visit a park like this with my parents, and we always brought some food with us. '
  + 'People look relaxed, although the weather is not perfect. If I lived near there, I would go every weekend because I like quiet places. Yesterday I have seen a similar place in my city.'
let cookie = ''
async function call(path, { method, body, headers } = {}) {
  const response = await fetch(`${site}/api/${path}/`, { method: method ?? (body ? 'POST' : 'GET'), headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), cookie, ...headers }, body: body && JSON.stringify(body) })
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status} ${await response.text()}`)
  cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie
  return response.status === 204 ? null : response.json()
}
const wait = ms => new Promise(done => setTimeout(done, ms))

await call('teacher/session', { body: { key: process.env.ASSESSMENT_REVIEW_KEY } })
const { link } = await call('teacher/invitations', { body: { candidate: 'Live Check', email, send: true, settings: { camera: false } } })
let attempt = await call('attempts', { body: { token: link.split('#invite=')[1], consent: true } })
const headers = { 'X-Attempt-Key': attempt.key }
const { id } = attempt
while (attempt.task) {
  const { kind, options, parts, blanks, id: taskId } = attempt.task
  const value = kind === 'speaking' ? { audioBase64: voice, mimeType: 'audio/wav' } : kind === 'writing' ? writing : kind === 'choice' ? 0
    : kind === 'multipart' ? parts.map(() => 0) : kind === 'order' ? options.map((_, index) => index) : kind === 'words' ? [0] : kind === 'gaps' ? blanks.map(() => 'e') : 'I do not know'
  attempt = await call(`attempts/${id}/answer`, { body: { taskId, value }, headers })
}
const started = Date.now()
while (attempt.status === 'grading') { await wait(2000); attempt = await call('attempts/' + id, { headers }) }
const { report } = attempt
console.log(JSON.stringify({ seconds: Math.round((Date.now() - started) / 1000), basis: report.basis, level: report.level, score: report.score,
  open: report.open.map(({ skill, level, criteria, transcript, feedback, corrections, flags, reason }) => ({ skill, level, criteria, transcript, feedback, corrections, flags, reason })) }, null, 1))
for (let i = 0, found = []; found.length < 3; i += 1) {
  if (i > 30) throw new Error('Emails did not arrive')
  await wait(1000)
  const { messages } = await (await fetch(mailpit + '/api/v1/messages?limit=50')).json()
  found = messages.filter(message => message.To[0].Address === email || message.Subject.includes('Live Check'))
  if (found.length >= 3) console.log(found.map(message => `${message.To[0].Address === email ? 'student' : 'teacher'}: ${message.Subject} (${message.Attachments} attachments)`).join('\n'))
}
