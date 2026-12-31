import { createHash } from 'node:crypto'
import { maxTextChars, maxVoiceBytes, type Answer, type Task, type VoiceAnswer } from '../shared/assessment'
import type { BankItem, OpenItem } from './bank'

export class InvalidAnswer extends Error {}

/** Deterministic permutation: the same attempt always sees the same order, so nothing extra has to be stored. */
export function shuffled(size: number, seed: string): number[] {
  const order = Array.from({ length: size }, (_, index) => index)
  const bytes = createHash('sha256').update(seed).digest()
  for (let index = size - 1; index > 0; index -= 1) {
    const other = bytes.readUInt16BE(index % 15 * 2) % (index + 1)
    ;[order[index], order[other]] = [order[other], order[index]]
  }
  return order
}
const pick = <T>(values: T[], order: number[]) => order.map(index => values[index])

const seconds: Record<BankItem['format'], number> = {
  'real-word': 60, 'gap-fill': 120, 'sentence-completion': 60, reading: 120, 'interactive-reading': 240,
  dictation: 90, listening: 90, 'interactive-listening': 180, correction: 90, reconstruction: 90,
  'photo-writing': 300, 'open-writing': 600, 'photo-speaking': 150, 'extended-speaking': 150, scenario: 150,
}
const blank = /([\p{L}’]*)\{([\p{L}’]+)\}/gu
const gapsOf = (text: string) => [...text.matchAll(blank)].map(([, start, missing]) => ({ start, missing }))
const wordsOf = (item: Extract<BankItem, { kind: 'words' }>) => [...item.real, ...item.invented]
const tilesOf = (item: Extract<BankItem, { kind: 'order' }>) => item.sentence.split(' ')

/** The student's view of an item. Keys, transcripts and explanations stay on the server. */
export function present(item: BankItem, seed: string): Task {
  const key = seed + item.id
  const base = { id: item.id, skill: item.skill, kind: item.kind, format: item.format, prompt: item.prompt, seconds: seconds[item.format] }
  switch (item.kind) {
    case 'choice': return { ...base, passage: item.passage, audioSrc: item.audio, options: pick(item.options, shuffled(item.options.length, key)) }
    case 'multipart': return { ...base, passage: item.passage, parts: item.parts.map((part, index) => ({
      prompt: part.prompt, audioSrc: part.audio, options: pick(part.options, shuffled(part.options.length, key + index)),
    })) }
    case 'words': return { ...base, options: pick(wordsOf(item), shuffled(wordsOf(item).length, key)) }
    case 'order': return { ...base, options: pick(tilesOf(item), shuffled(tilesOf(item).length, key)) }
    case 'text': return { ...base, passage: item.passage, audioSrc: item.audio }
    case 'gaps': return { ...base, segments: item.text.split(/[\p{L}’]*\{[\p{L}’]+\}/u),
      blanks: gapsOf(item.text).map(({ start, missing }) => ({ start, missing: missing.length })) }
  }
}
export function presentOpen(item: OpenItem): Task {
  return { id: item.id, skill: item.skill, kind: item.skill, format: item.format, prompt: item.prompt, guidance: item.guidance,
    seconds: item.seconds, audioSrc: item.audio, imageSrc: item.image?.src, imageAlt: item.image?.alt }
}

const normalWords = (value: string) => value.normalize('NFKC').toLowerCase().replace(/['’]/g, '').match(/[\p{L}\d]+/gu) ?? []
export function dictationCredit(expected: string, actual: string): number {
  const reference = normalWords(expected)
  const answer = normalWords(actual)
  let row = Array.from({ length: answer.length + 1 }, (_, index) => index)
  for (const [index, word] of reference.entries()) {
    const next = [index + 1]
    for (const [j, candidate] of answer.entries()) {
      next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + Number(candidate !== word)))
    }
    row = next
  }
  return Math.max(0, 1 - row[answer.length] / Math.max(1, reference.length))
}
const same = (first: string, second: string) => normalWords(first).join(' ') === normalWords(second).join(' ')

function indexes(value: Answer, length: number, limit: number, lowest = 0): number[] {
  if (!Array.isArray(value) || value.length > length
    || !value.every((entry): entry is number => Number.isInteger(entry) && Number(entry) >= lowest && Number(entry) < limit)) {
    throw new InvalidAnswer('Invalid selection')
  }
  return value
}

export type Scored = { credit: number; given: string; correct: string }
/** Scores an objective answer. null (skipped or out of time) always earns nothing. */
export function score(item: BankItem, seed: string, value: Answer): Scored {
  const key = seed + item.id
  switch (item.kind) {
    case 'choice': {
      const order = shuffled(item.options.length, key)
      if (value !== null && (typeof value !== 'number' || !(value in order))) throw new InvalidAnswer('Invalid choice')
      const chosen = value === null ? undefined : order[value]
      return { credit: Number(chosen === 0), given: chosen === undefined ? '' : item.options[chosen], correct: item.options[0] }
    }
    case 'multipart': {
      const answers = value === null ? [] : indexes(value, item.parts.length, 4, -1)
      const chosen = item.parts.map((part, index) => answers[index] === undefined || answers[index] < 0
        ? undefined : shuffled(part.options.length, key + index)[answers[index]])
      const wrong = item.parts.flatMap((part, index) => chosen[index] === 0 ? [] : [{ number: index + 1, given: part.options[chosen[index] ?? -1] ?? '—', correct: part.options[0] }])
      return { credit: 1 - wrong.length / item.parts.length,
        given: wrong.map(entry => `${entry.number}. ${entry.given}`).join('\n'), correct: wrong.map(entry => `${entry.number}. ${entry.correct}`).join('\n') }
    }
    case 'words': {
      const all = wordsOf(item)
      const order = shuffled(all.length, key)
      const chosen = new Set(value === null ? [] : indexes(value, all.length, all.length).map(index => order[index]))
      const hits = item.real.filter((_, index) => chosen.has(index)).length
      const falseAlarms = item.invented.filter((_, index) => chosen.has(item.real.length + index)).length
      // Invented words cancel hits, so selecting everything earns nothing.
      return { credit: Math.max(0, hits / item.real.length - falseAlarms / item.invented.length),
        given: [...chosen].map(index => all[index]).join(', '), correct: item.real.join(', ') }
    }
    case 'order': {
      const tiles = tilesOf(item)
      const order = shuffled(tiles.length, key)
      const positions = value === null ? [] : indexes(value, tiles.length, tiles.length)
      if (new Set(positions).size !== positions.length) throw new InvalidAnswer('Repeated word')
      const given = positions.map(index => tiles[order[index]]).join(' ')
      return { credit: Number([item.sentence, ...item.alternatives ?? []].includes(given)), given, correct: item.sentence }
    }
    case 'gaps': {
      const expected = gapsOf(item.text)
      if (value !== null && (!Array.isArray(value) || value.length > expected.length || !value.every(entry => typeof entry === 'string' && entry.length <= 30))) {
        throw new InvalidAnswer('Invalid words')
      }
      const typed = (value ?? []) as string[]
      // Accept the missing letters or the whole word.
      const right = expected.map(({ start, missing }, index) => [missing, start + missing].some(option => same(option, typed[index] ?? '')))
      return { credit: right.filter(Boolean).length / expected.length,
        given: expected.map(({ start }, index) => right[index] ? '' : start + (typed[index] || '…')).filter(Boolean).join(', '),
        correct: expected.map(({ start, missing }, index) => right[index] ? '' : start + missing).filter(Boolean).join(', ') }
    }
    case 'text': {
      if (value !== null && (typeof value !== 'string' || value.length > 300)) throw new InvalidAnswer('Invalid text')
      const given = value?.trim() ?? ''
      const credit = item.format === 'dictation' ? dictationCredit(item.accepted[0], given) : Number(item.accepted.some(option => same(option, given)))
      return { credit, given, correct: item.accepted[0] }
    }
  }
}

const maxBase64 = Math.ceil(maxVoiceBytes / 3) * 4
const supportedMime = /^(audio\/(?:webm|ogg|mp4|wav))(?:\s*;\s*codecs\s*=\s*(?:"[\w., -]+"|[\w., -]+))?$/i
const signatures: Record<string, (bytes: Buffer) => boolean> = {
  'audio/webm': bytes => bytes.readUInt32BE(0) === 0x1a45dfa3,
  'audio/ogg': bytes => bytes.toString('ascii', 0, 4) === 'OggS',
  'audio/mp4': bytes => bytes.toString('ascii', 4, 8) === 'ftyp',
  'audio/wav': bytes => bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE',
}
export function readVoice(value: Answer): VoiceAnswer {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new InvalidAnswer('Recording required')
  const { audioBase64, mimeType } = value
  if (typeof audioBase64 !== 'string' || audioBase64.length < 16 || audioBase64.length > maxBase64 || audioBase64.length % 4
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(audioBase64) || typeof mimeType !== 'string' || mimeType.length > 80) throw new InvalidAnswer('Invalid recording')
  const mime = supportedMime.exec(mimeType.trim())?.[1].toLowerCase()
  const bytes = Buffer.from(audioBase64, 'base64')
  if (!mime || bytes.length > maxVoiceBytes || bytes.length < 12 || !signatures[mime](bytes)) throw new InvalidAnswer('Unsupported recording')
  return { audioBase64, mimeType: mime }
}
export function readWriting(value: Answer): string {
  if (typeof value !== 'string' || value.length > maxTextChars) throw new InvalidAnswer('Invalid written response')
  return value.trim()
}
