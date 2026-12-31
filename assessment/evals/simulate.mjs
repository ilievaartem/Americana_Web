// Monte Carlo check of the adaptive engine. Usage:
//   node evals/simulate.mjs [--students 2000] [--seed 1] [--engine path/to/engine.ts] [--synthetic] [--json]
// Simulated students are not real students: this measures the algorithm, not the validity of the questions.
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { writeFileSync } from 'node:fs'

const flag = name => process.argv.includes('--' + name)
const option = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1] }
const students = Number(option('students', 2000))
const skills = ['reading', 'listening', 'grammar', 'vocabulary']

export function random(seed) {
  let state = seed >>> 0
  return () => {
    state = state + 0x6D2B79F5 | 0
    let t = Math.imul(state ^ state >>> 15, 1 | state)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
const normal = rng => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng())
const band = theta => Math.max(0, Math.min(5, Math.floor(theta + 3)))

function syntheticPool() {
  const formats = {
    reading: [['reading', 1, .25], ['interactive-reading', 1.3, .2]],
    listening: [['listening', 1, .25], ['dictation', 1.1, 0], ['interactive-listening', 1.3, .2]],
    grammar: [['sentence-completion', 1, .25], ['correction', 1.1, 0], ['reconstruction', .9, 0]],
    vocabulary: [['real-word', 1.1, .1], ['gap-fill', 1.2, 0], ['sentence-completion', 1, .25]],
  }
  return skills.flatMap(skill => [0, 1, 2, 3, 4, 5].flatMap(level => [0, 1, 2, 3].map(n => {
    const [format, a, c] = formats[skill][n % formats[skill].length]
    return { id: `${skill}-${level}-${n}`, skill, format, a, b: level - 2.5, c, topic: ['work', 'home', 'travel', 'culture'][(n + level) % 4] }
  })))
}
const partial = new Set(['dictation', 'gap-fill', 'real-word', 'interactive-reading', 'interactive-listening'])

const engine = await import(pathToFileURL(resolve(option('engine', 'api/engine.ts'))).href)
const pool = flag('synthetic') ? syntheticPool() : (await import('../dist-api/api/bank/index.js')).enginePool()
const limits = { min: 16, max: 22, targetSe: .5 }
const rng = random(Number(option('seed', 1)))
const exposure = new Map()
const lengths = []
const timings = []
const rows = []
for (let n = 0; n < students; n += 1) {
  const general = normal(rng)
  // Shared factor loading sqrt(.75) gives a .75 correlation between skills.
  const truth = Object.fromEntries(skills.map(skill => [skill, -.3 + 1.2 * (Math.sqrt(.75) * general + .5 * normal(rng))]))
  const drift = new Map()
  const responses = []
  for (;;) {
    const started = performance.now()
    const item = engine.nextItem({ responses, pool, seen: new Set(), limits, rng })
    timings.push(performance.now() - started)
    if (!item) break
    if (responses.some(response => response.item.id === item.id)) throw new Error('Repeated item ' + item.id)
    if (responses.length > limits.max) throw new Error('Test exceeded its maximum length')
    if (!drift.has(item.id)) drift.set(item.id, .4 * normal(rng))
    const p = item.c + (1 - item.c) / (1 + Math.exp(-1.7 * item.a * (truth[item.skill] - item.b - drift.get(item.id))))
    const credit = partial.has(item.format)
      ? [0, 1, 2, 3].reduce(sum => sum + Number(rng() < p), 0) / 4
      : Number(rng() < p)
    responses.push({ item, credit })
    exposure.set(item.id, (exposure.get(item.id) ?? 0) + 1)
  }
  lengths.push(responses.length)
  const estimate = engine.estimate(responses)
  for (const skill of skills) rows.push({ truth: truth[skill], ...estimate[skill] })
}
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length
const share = test => mean(rows.map(row => Number(test(row))))
timings.sort((x, y) => x - y)
const report = {
  students, pool: pool.length,
  rmse: Math.sqrt(mean(rows.map(row => (row.theta - row.truth) ** 2))),
  bias: mean(rows.map(row => row.theta - row.truth)),
  exactBand: share(row => band(row.theta) === band(row.truth)),
  withinOneBand: share(row => Math.abs(band(row.theta) - band(row.truth)) <= 1),
  coverage95: share(row => Math.abs(row.theta - row.truth) <= 1.96 * row.se),
  meanSe: mean(rows.map(row => row.se)),
  meanItems: mean(lengths), minItems: Math.min(...lengths), maxItems: Math.max(...lengths),
  maxExposure: Math.max(...exposure.values()) / students,
  itemsUsed: exposure.size / pool.length,
  p95Ms: timings[Math.floor(timings.length * .95)],
}
for (const key of Object.keys(report)) report[key] = Number(report[key].toFixed(3))
console.log(flag('json') ? JSON.stringify(report) : report)
const output = option('out')
if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
