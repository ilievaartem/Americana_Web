import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { load, rightAnswer } from './helpers.mjs'

const { bank, open } = await load('api/bank/index')
const { dictationCredit, InvalidAnswer, present, presentOpen, readVoice, score, shuffled } = await load('api/items')
const { formats, levels, objectiveSkills } = await load('shared/assessment')

test('the bank covers every objective skill at every level and every format', () => {
  for (const skill of objectiveSkills) for (const level of levels) assert.ok(bank.some(item => item.skill === skill && item.level === level), `${skill} ${level}`)
  const used = new Set([...bank, ...open].map(item => item.format))
  assert.deepEqual(formats.filter(format => !used.has(format)), [])
})

for (const item of bank) test(`item ${item.id} accepts its key, rejects a skip and hides the answer`, () => {
  for (const seed of ['one', 'two']) {
    const result = score(item, seed, rightAnswer(item, seed, shuffled))
    assert.equal(result.credit, 1, JSON.stringify(result))
    assert.equal(score(item, seed, null).credit, 0)
  }
  const task = present(item, 'one')
  for (const secret of ['why', 'accepted', 'sentence', 'real', 'invented', 'alternatives', 'level', 'context', 'text']) assert.ok(!(secret in task), secret)
  for (const options of [item.options, ...(item.parts ?? []).map(part => part.options)].filter(Boolean)) assert.equal(new Set(options).size, options.length)
  for (const source of [task.audioSrc, ...(task.parts ?? []).map(part => part.audioSrc)].filter(Boolean)) assert.ok(existsSync('public' + source), source)
  assert.ok(item.why.length > 10)
})

test('open prompts have their media and never reveal the reference description', () => {
  for (const item of open) {
    const task = presentOpen(item)
    assert.ok(!('context' in task))
    for (const source of [task.imageSrc, task.audioSrc].filter(Boolean)) assert.ok(existsSync('public' + source), source)
  }
})

test('selecting every word earns nothing', () => {
  const item = bank.find(entry => entry.kind === 'words')
  assert.equal(score(item, 's', Array.from({ length: item.real.length + item.invented.length }, (_, index) => index)).credit, 0)
})
test('dictation gives partial credit and ignores case, punctuation and apostrophes', () => {
  assert.equal(dictationCredit('I don’t know.', "i dont KNOW"), 1)
  assert.equal(dictationCredit('one two three four', 'one two three'), .75)
  assert.equal(dictationCredit('one two', 'completely unrelated words here'), 0)
})
test('malformed answers are refused', () => {
  const by = kind => bank.find(item => item.kind === kind)
  const bad = [[by('choice'), 9], [by('choice'), 'x'], [by('choice'), 1.5], [by('words'), [99]], [by('order'), [0, 0]], [by('gaps'), [1]], [by('text'), 'x'.repeat(301)], [by('multipart'), [7]]]
  for (const [item, value] of bad) assert.throws(() => score(item, 's', value), InvalidAnswer, item.kind + JSON.stringify(value))
})
test('a recording must really be the audio type it claims to be', () => {
  const wav = Buffer.concat([Buffer.from('RIFF0000WAVE'), Buffer.alloc(40)]).toString('base64')
  assert.equal(readVoice({ audioBase64: wav, mimeType: 'audio/wav' }).mimeType, 'audio/wav')
  assert.throws(() => readVoice({ audioBase64: wav, mimeType: 'audio/webm' }), InvalidAnswer)
  assert.throws(() => readVoice({ audioBase64: wav, mimeType: 'text/html' }), InvalidAnswer)
  assert.throws(() => readVoice({ audioBase64: '<script>alert(1)</script>', mimeType: 'audio/wav' }), InvalidAnswer)
})
