import { levels, type Format, type ObjectiveSkill } from '../../shared/assessment'
import type { EngineItem } from '../engine'
import { language } from './language'
import { listening } from './listening'
import { open } from './open'
import { reading } from './reading'
import { band, type BankItem } from './types'

export { band, type BankItem, type OpenItem } from './types'
export { open } from './open'

export const bank: readonly BankItem[] = [...reading, ...listening, ...language]

/**
 * Expert priors, not calibrated parameters: discrimination a, difficulty shift and guessing c per format.
 * Typed answers need production, so they are slightly harder than recognising the same thing in a list.
 */
const priors: Partial<Record<Format, [a: number, shift: number, c: number]>> = {
  reading: [1, 0, .25],
  'interactive-reading': [1.2, 0, .25],
  listening: [1, 0, .25],
  dictation: [1.1, .1, 0],
  'interactive-listening': [1.2, 0, .25],
  'sentence-completion': [1, 0, .25],
  correction: [1.1, .2, 0],
  reconstruction: [.9, .1, .05],
  'real-word': [1, 0, .1],
  'gap-fill': [1.1, .1, 0],
}

export function toEngineItem(item: Pick<BankItem, 'id' | 'skill' | 'format' | 'level' | 'topic'>): EngineItem {
  const [a, shift, c] = priors[item.format] ?? [1, 0, .25]
  return { id: item.id, skill: item.skill as ObjectiveSkill, format: item.format, topic: item.topic, a, b: band[item.level] + shift, c }
}
export const enginePool = () => bank.map(toEngineItem)

const ids = [...bank, ...open].map(item => item.id)
if (new Set(ids).size !== ids.length) throw new Error('Question identifiers must be unique')
for (const item of bank) if (!levels.includes(item.level)) throw new Error('Unknown level in ' + item.id)
