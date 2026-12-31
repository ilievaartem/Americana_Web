import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load, seeded } from './helpers.mjs'

const { enginePool } = await load('api/bank/index')
const { estimate, nextItem } = await load('api/engine')
const { buildReport, toLevel, toScore } = await load('api/report')
const pool = enginePool()
const limits = { min: 16, max: 22, targetSe: .5 }
const mean = abilities => Object.values(abilities).reduce((sum, ability) => sum + ability.theta, 0) / 4

function run(answer, seed = 1, seen = new Set()) {
  const rng = seeded(seed)
  const responses = []
  for (;;) {
    const item = nextItem({ responses, pool, seen, limits, rng })
    if (!item) return responses
    responses.push({ item, credit: answer(item, responses.length) })
  }
}

test('difficulty rises after right answers and falls after wrong ones', () => {
  const difficulty = responses => responses.slice(-6).reduce((sum, response) => sum + response.item.b, 0) / 6
  assert.ok(difficulty(run(() => 1)) > 1)
  assert.ok(difficulty(run(() => 0)) < -1)
})
test('the test respects its length limits, repeats nothing and covers all four skills', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const responses = run((_, index) => index % 2, seed)
    assert.ok(responses.length >= limits.min && responses.length <= limits.max)
    assert.equal(new Set(responses.map(response => response.item.id)).size, responses.length)
    assert.ok(Math.min(...['reading', 'listening', 'grammar', 'vocabulary'].map(skill => responses.filter(response => response.item.skill === skill).length)) >= 3)
  }
})
test('two attempts by the same student do not share questions while others are left', () => {
  const first = run(() => .5)
  const seen = new Set(first.map(response => response.item.id))
  const repeated = run(() => .5, 2, seen).filter(response => seen.has(response.item.id))
  assert.equal(repeated.length, 0)
})
test('different attempts vary', () => {
  const ids = seed => new Set(run(() => 1, seed).map(response => response.item.id))
  const [one, two] = [ids(5), ids(6)]
  assert.ok([...one].some(id => !two.has(id)))
})
test('skills are estimated separately', () => {
  const abilities = estimate(run(item => Number(item.skill !== 'listening')))
  assert.ok(abilities.reading.theta - abilities.listening.theta > 1)
})
test('evidence narrows uncertainty', () => {
  const responses = run((_, index) => index % 2)
  assert.ok(estimate(responses).grammar.se < estimate([]).grammar.se)
  assert.ok(Math.abs(mean(estimate([]))) < 1)
})

test('levels and scores share one scale', () => {
  assert.deepEqual([-2.5, -1.5, -.5, .5, 1.5, 2.5].map(toLevel), ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])
  assert.deepEqual([toScore(-9), toScore(0), toScore(9)], [0, 50, 100])
})
const grade = (skill, position, extra = {}) => ({ taskId: skill + position, skill, prompt: 'p', criteria: { grammar: 'B1', vocabulary: 'B1' }, level: 'B1', position, feedback: '', corrections: [], flags: [], ...extra })
const input = { mistakes: [], plannedOpen: 5, finished: true }
test('a report without open answers is partial and never claims high confidence', () => {
  const report = buildReport({ ...input, responses: run(() => 1), open: [] })
  assert.equal(report.basis, 'partial')
  assert.notEqual(report.confidence, 'high')
  assert.equal(report.skills.writing.level, null)
  assert.match(report.explanation.join(' '), /частковий/)
})
test('a complete report explains the level and the next step', () => {
  const open = [grade('writing', 2), grade('writing', 2.2), grade('speaking', 2), grade('speaking', 1.8), grade('speaking', 2.1)]
  const report = buildReport({ ...input, responses: run((_, index) => index % 2), open })
  assert.equal(report.basis, 'complete')
  assert.ok(report.nextLevel.steps.length && report.strengths.length && report.recommendations.length)
  assert.ok(!('position' in report.open[0]))
})
test('no answers give no level', () => assert.equal(buildReport({ ...input, responses: [], open: [] }).level, null))
