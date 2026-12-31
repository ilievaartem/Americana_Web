import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { createTransport, type Transporter } from 'nodemailer'
import { skills, type EventKind, type Report } from '../shared/assessment'
import { confidenceNames, eventNames, notCertificate, skillNames } from '../shared/labels'
import { config } from './config'
import { Database } from './database'

type Message = { to: string; subject: string; text: string; html: string }
type Block = string | { heading: string } | { list: string[] } | { table: [string, string][] } | { link: string; label: string }

const maxTries = 6
const escape = (value: string) => value.replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`)
const date = new Intl.DateTimeFormat('uk', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Kyiv' })
/** Header values must stay on one line whatever a name contains. */
const oneLine = (value: string) => value.replace(/[\r\n\t]+/g, ' ').slice(0, 150)

export function renderMessage(to: string, subject: string, blocks: Block[]): Message {
  const text = blocks.map(block => {
    if (typeof block === 'string') return block
    if ('heading' in block) return '\n' + block.heading.toUpperCase()
    if ('list' in block) return block.list.map(entry => '• ' + entry).join('\n')
    if ('table' in block) return block.table.map(([name, value]) => `${name}: ${value}`).join('\n')
    return `${block.label}: ${block.link}`
  }).join('\n')
  const html = blocks.map(block => {
    if (typeof block === 'string') return `<p style="margin:0 0 12px;line-height:1.55">${escape(block)}</p>`
    if ('heading' in block) return `<h2 style="margin:24px 0 8px;font-size:18px">${escape(block.heading)}</h2>`
    if ('list' in block) return `<ul style="margin:0 0 12px;padding-left:20px;line-height:1.55">${block.list.map(entry => `<li style="margin-bottom:6px">${escape(entry).replaceAll('\n', '<br>')}</li>`).join('')}</ul>`
    if ('table' in block) return `<table role="presentation" style="border-collapse:collapse;width:100%">${block.table.map(([name, value]) => `<tr><td style="padding:7px 0;border-bottom:1px solid #d7dce5">${escape(name)}</td><td style="padding:7px 0;border-bottom:1px solid #d7dce5;text-align:right"><strong>${escape(value)}</strong></td></tr>`).join('')}</table>`
    return `<p style="margin:20px 0"><a href="${escape(block.link)}" style="background:#a92c3f;color:#fff;padding:12px 18px;border-radius:5px;text-decoration:none;font-weight:bold">${escape(block.label)}</a></p>`
  }).join('')
  return { to, subject: oneLine(subject), text,
    html: `<!doctype html><html lang="uk"><body style="margin:0;background:#fcfcfa;color:#14274c;font-family:Arial,sans-serif"><div style="max-width:600px;margin:auto;padding:24px"><p style="margin:0 0 20px;padding-bottom:12px;border-bottom:1px solid #14274c;font-weight:bold">Americana English</p>${html}</div></body></html>` }
}

const scale = notCertificate
const scores = (report: Report): [string, string][] => skills.map(skill => {
  const { level, score } = report.skills[skill]
  return [skillNames[skill], level ? `${level} · ${score} зі 100` : 'без оцінки']
})
const overall = (report: Report): [string, string][] => [
  ['Орієнтовний рівень', report.level ?? 'не визначено'],
  ['Загальний бал', report.score === null ? '—' : `${report.score} зі 100`],
  ['Імовірний діапазон', report.low && report.high ? (report.low === report.high ? report.low : `${report.low}–${report.high}`) : '—'],
  ['Впевненість оцінки', confidenceNames[report.confidence]],
]

export function studentReport(to: string, candidate: string, report: Report, link: string): Message {
  const mistakes = report.mistakes.slice(0, 6).map(mistake =>
    `${mistake.prompt}\nВаша відповідь: ${mistake.given || 'немає'}\nПравильно: ${mistake.correct}\n${mistake.explanation}`)
  const corrections = report.open.flatMap(grade => grade.corrections).slice(0, 5).map(({ quote, correction, explanation }) => `${quote} → ${correction}. ${explanation}`)
  return renderMessage(to, `Ваш результат тесту з англійської: ${report.level ?? 'частковий'}`, [
    candidate ? `Вітаємо, ${candidate}!` : 'Вітаємо!', 'Ви завершили тест Americana English. Ось ваш результат.',
    { table: overall(report) }, { heading: 'Навички' }, { table: scores(report) },
    { heading: 'Чому такий рівень' }, ...report.explanation,
    ...(report.strengths.length ? [{ heading: 'Що вдалося' }, { list: report.strengths }] : []),
    ...(report.weaknesses.length ? [{ heading: 'Що підтягнути' }, { list: report.weaknesses }] : []),
    ...(report.nextLevel?.steps.length ? [{ heading: `Як дійти до ${report.nextLevel.level}` }, { list: report.nextLevel.steps }] : []),
    ...(report.open.some(grade => grade.feedback) ? [{ heading: 'Про письмо й говоріння' }, { list: report.open.flatMap(grade => grade.feedback || []) }] : []),
    ...(mistakes.length ? [{ heading: 'Розбір помилок' }, { list: mistakes }] : []),
    ...(corrections.length ? [{ heading: 'Виправлення у ваших відповідях' }, { list: corrections }] : []),
    ...(report.recommendations.length ? [{ heading: 'Поради' }, { list: report.recommendations }] : []),
    { link, label: 'Відкрити повний звіт' }, scale + ' Письмо й говоріння оцінила програма, тому викладач може скоригувати висновок.',
  ])
}

export function teacherReport(to: string, input: { candidate: string; email: string; finishedAt: number; report: Report; events: [EventKind, number][]; link: string }): Message {
  const { candidate, email, finishedAt, report, events, link } = input
  const flagged = report.open.filter(grade => grade.flags.length).length
  return renderMessage(to, `Результат тесту: ${candidate || email || 'учень'}, ${report.level ?? 'частковий'}`, [
    { table: [['Учень', candidate || '—'], ['Email', email || '—'], ['Завершено', date.format(finishedAt)], ...overall(report)] },
    { heading: 'Навички' }, { table: scores(report) }, { heading: 'Пояснення рівня' }, ...report.explanation,
    ...(report.strengths.length ? [{ heading: 'Сильні сторони' }, { list: report.strengths }] : []),
    ...(report.weaknesses.length ? [{ heading: 'Слабкі сторони' }, { list: report.weaknesses }] : []),
    ...(report.open.some(grade => grade.feedback) ? [{ heading: 'Висновки ШІ про письмо й говоріння' }, { list: report.open.flatMap(grade => grade.feedback || []) }] : []),
    ...(flagged ? [`Відповідей, які варто прочитати особисто: ${flagged}.`] : []),
    { heading: 'Події під час тесту' },
    ...(events.length ? [{ table: events.map(([kind, count]): [string, string] => [eventNames[kind], String(count)]) }] : ['Подій не зафіксовано.']),
    'Автоматичні спостереження можуть бути помилковими й не впливають на оцінку. Вони не доводять порушення: перегляньте їх самостійно.',
    { link, label: 'Відкрити повний звіт і знімки' }, 'Знімки доступні лише в кабінеті викладача після входу. ' + scale,
  ])
}

/** Emails go to a database queue first, so a mail server failure never loses a report. */
@Injectable()
export class Mailer implements OnModuleDestroy {
  private readonly logger = new Logger('Mailer')
  private readonly transport: Transporter | null = config.mail.host ? createTransport({
    host: config.mail.host, port: config.mail.port, secure: config.mail.secure, connectionTimeout: 10_000, socketTimeout: 20_000,
    ...(config.mail.user ? { auth: { user: config.mail.user, pass: config.mail.pass } } : {}),
  }) : null
  private readonly timer = setInterval(() => void this.flush(), 5_000).unref()
  private busy = false

  constructor(private readonly store: Database) {}
  onModuleDestroy() { clearInterval(this.timer); this.transport?.close() }

  queue(kind: string, message: Message, attemptId: string | null = null) {
    this.store.run('INSERT INTO emails (id, attempt_id, kind, message, created_at, next_try) VALUES (?, ?, ?, ?, ?, ?)',
      randomUUID(), attemptId, kind, this.store.vault.seal(JSON.stringify(message)), Date.now(), Date.now())
    setImmediate(() => void this.flush())
  }

  code(to: string, code: string) {
    this.queue('code', renderMessage(to, 'Код для тесту Americana English', [
      'Введіть цей код на сторінці тесту. Він дійсний 15 хвилин.', { heading: code }, 'Якщо ви не відкривали тест, просто не зважайте на цей лист.']))
  }

  invitation(to: string, candidate: string, link: string, expiresAt: number) {
    this.queue('invitation', renderMessage(to, 'Запрошення на тест з англійської', [
      candidate ? `Вітаємо, ${candidate}!` : 'Вітаємо!', 'Викладач Americana English запрошує вас визначити рівень англійської. Тест триває приблизно 45 хвилин.',
      'Підготуйте тихе місце, мікрофон і камеру. Перед початком ви побачите, які дані збираються, і зможете погодитися або відмовитися.',
      { link, label: 'Відкрити тест' }, `Посилання особисте, на одну спробу. Діє до ${date.format(expiresAt)}.`]))
  }

  async flush() {
    if (this.busy || !this.transport) return
    this.busy = true
    try {
      for (const row of this.store.all('SELECT id, message, tries FROM emails WHERE sent_at IS NULL AND message IS NOT NULL AND tries < ? AND next_try <= ? ORDER BY created_at LIMIT 10', maxTries, Date.now())) {
        const tries = Number(row.tries) + 1
        try {
          await this.transport.sendMail({ from: config.mail.from, ...JSON.parse(this.store.vault.open(row.message as Uint8Array)) as Message })
          // The body holds personal data and private links, so it is dropped as soon as it has been delivered.
          this.store.run('UPDATE emails SET sent_at = ?, tries = ?, message = NULL, error = NULL WHERE id = ?', Date.now(), tries, String(row.id))
        } catch (error) {
          const code = (error as { code?: string }).code ?? 'UNKNOWN'
          this.logger.warn(`Email delivery failed (${code}), try ${tries}`)
          this.store.run('UPDATE emails SET tries = ?, error = ?, next_try = ? WHERE id = ?', tries, code, Date.now() + 15_000 * 4 ** (tries - 1), String(row.id))
        }
      }
    } finally { this.busy = false }
  }
}
