// Unit tests run against the compiled API with an in-memory database and no outside services.
process.env.ASSESSMENT_REVIEW_KEY = 'unit-test-teacher-key-0123456789'
process.env.ASSESSMENT_TEACHER_EMAIL = 'teacher@example.test'
process.env.ASSESSMENT_GRADER_URL ??= 'http://127.0.0.1:9'
export const load = async name => {
  const loaded = await import('../../dist-api/' + name + '.js')
  return { ...loaded.default, ...loaded }
}
export function seeded(seed) {
  let state = seed
  return () => {
    state = state + 0x6D2B79F5 | 0
    let t = Math.imul(state ^ state >>> 15, 1 | state)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
/** The answer that scores full marks, found through the public scoring function's inputs. */
export function rightAnswer(item, seed, shuffled) {
  const key = seed + item.id
  switch (item.kind) {
    case 'choice': return shuffled(item.options.length, key).indexOf(0)
    case 'multipart': return item.parts.map((part, index) => shuffled(part.options.length, key + index).indexOf(0))
    case 'words': { const order = shuffled(item.real.length + item.invented.length, key); return item.real.map((_, index) => order.indexOf(index)) }
    case 'order': { const tiles = item.sentence.split(' '); const order = shuffled(tiles.length, key); return tiles.map((_, index) => order.indexOf(index)) }
    case 'gaps': return [...item.text.matchAll(/\{([\p{L}’]+)\}/gu)].map(match => match[1])
    case 'text': return item.accepted[0]
  }
}
