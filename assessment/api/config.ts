import { randomBytes } from 'node:crypto'

const text = (name: string) => process.env[name]?.trim() ?? ''
const memory = ':memory:'
const database = text('ASSESSMENT_REVIEW_DB') || memory
const dataKey = text('ASSESSMENT_DATA_KEY')
// An unencrypted or unreadable archive is worse than a service that refuses to start.
if (database !== memory && dataKey.length < 24) throw new Error('ASSESSMENT_DATA_KEY (24+ characters) is required for a persistent database')

export const config = {
  database,
  dataKey: dataKey || randomBytes(32).toString('base64url'),
  reviewKey: text('ASSESSMENT_REVIEW_KEY'),
  graderUrl: text('ASSESSMENT_GRADER_URL') || 'http://127.0.0.1:3102',
  publicUrl: (text('ASSESSMENT_PUBLIC_URL') || 'http://localhost:3100/english-assessment').replace(/\/$/, ''),
  secureCookie: text('ASSESSMENT_COOKIE_SECURE') === '1',
  teacherEmail: text('ASSESSMENT_TEACHER_EMAIL'),
  mail: {
    host: text('ASSESSMENT_SMTP_HOST'),
    port: Number(text('ASSESSMENT_SMTP_PORT') || 1025),
    secure: text('ASSESSMENT_SMTP_SECURE') === '1',
    user: text('ASSESSMENT_SMTP_USER'),
    pass: text('ASSESSMENT_SMTP_PASS'),
    from: text('ASSESSMENT_SMTP_FROM') || 'Americana English <assessment@localhost>',
  },
}
