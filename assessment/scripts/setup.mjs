// Creates the missing secrets in .review.env. Existing values are kept and nothing is printed.
// Usage: npm run setup -- [--teacher=teacher@example.com]
import { randomBytes } from 'node:crypto'
import { appendFileSync, chmodSync, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const file = resolve(import.meta.dirname, '..', '.review.env')
const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
const teacher = process.argv.find(argument => argument.startsWith('--teacher='))?.slice(10)
const wanted = {
  ASSESSMENT_REVIEW_KEY: randomBytes(24).toString('base64url'),
  ASSESSMENT_DATA_KEY: randomBytes(32).toString('base64url'),
  ...(teacher ? { ASSESSMENT_TEACHER_EMAIL: teacher } : {}),
}
const added = Object.entries(wanted).filter(([name]) => !new RegExp(`^${name}=.+`, 'm').test(text))
if (added.length) {
  appendFileSync(file, (text && !text.endsWith('\n') ? '\n' : '') + added.map(([name, value]) => `${name}=${value}\n`).join(''), { mode: 0o600 })
  chmodSync(file, 0o600)
}
console.log(added.length ? 'Added to .review.env: ' + added.map(([name]) => name).join(', ') : '.review.env is complete')
