import {
  criteria, levels, openSkills, skills,
  type Confidence, type Level, type Mistake, type ObjectiveSkill, type OpenGrade, type OpenSkill, type Report, type Skill, type SkillReport,
} from '../shared/assessment'
import { skillNames } from '../shared/labels'
import { estimate, type Ability, type EngineResponse } from './engine'

/** Level bands are one unit wide on the ability scale, with cuts at -2, -1, 0, 1 and 2. */
export const toLevel = (theta: number): Level => levels[Math.max(0, Math.min(5, Math.floor(theta + 3)))]
export const toScore = (theta: number) => Math.round(Math.max(0, Math.min(100, (theta + 3) / 6 * 100)))

function normalCdf(z: number) {
  // Zelen and Severo approximation, accurate far beyond what a confidence label needs.
  const t = 1 / (1 + .2316419 * Math.abs(z))
  const tail = Math.exp(-z * z / 2) * .3989423 * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
  return z > 0 ? 1 - tail : tail
}
/** Chance that the true ability lies in the reported band, given the standard error. */
export function bandProbability({ theta, se }: Ability) {
  const index = levels.indexOf(toLevel(theta))
  const above = index === 5 ? 1 : normalCdf((index - 2 - theta) / se)
  const below = index === 0 ? 0 : normalCdf((index - 3 - theta) / se)
  return above - below
}
const confidenceOf = (ability: Ability): Confidence => {
  const probability = bandProbability(ability)
  return probability >= .8 ? 'high' : probability >= .55 ? 'medium' : 'low'
}

/** Assumed spread of one AI-scored response around the true level. An assumption until teachers' marks are compared. */
const openResponseSd = .7
function openAbility(positions: number[]): Ability | null {
  if (!positions.length) return null
  const mean = positions.reduce((sum, value) => sum + value, 0) / positions.length
  const spread = Math.sqrt(positions.reduce((sum, value) => sum + (value - mean) ** 2, 0) / positions.length)
  return { theta: mean - 2.5, se: Math.max(openResponseSd, spread) / Math.sqrt(positions.length) }
}
function combine(first: Ability | null, second: Ability | null): Ability | null {
  if (!first || !second) return first ?? second
  const [w1, w2] = [first.se ** -2, second.se ** -2]
  return { theta: (first.theta * w1 + second.theta * w2) / (w1 + w2), se: (w1 + w2) ** -.5 }
}

const canDo: Record<Skill, Record<Level, string>> = {
  reading: { A1: 'розумієте дуже короткі повсякденні тексти', A2: 'знаходите потрібні факти в простих повідомленнях', B1: 'розумієте головну думку зрозумілих текстів на знайомі теми', B2: 'стежите за аргументами й деталями у статтях', C1: 'розумієте складні тексти та позицію автора', C2: 'вловлюєте іронію, підтекст і тонкі відтінки' },
  listening: { A1: 'розумієте знайомі слова й короткі фрази', A2: 'розумієте прості репліки на побутові теми', B1: 'стежите за розмовою на знайому тему', B2: 'розумієте більшість розмов у природному темпі', C1: 'розумієте натяки й неявно висловлені думки', C2: 'розумієте ідіоматичне мовлення без зусиль' },
  writing: { A1: 'пишете окремі прості речення', A2: 'пишете короткі пов’язані повідомлення', B1: 'пишете зв’язні тексти на знайомі теми', B2: 'обґрунтовуєте думку чітко й докладно', C1: 'пишете добре структуровані тексти на складні теми', C2: 'пишете точно, гнучко й у потрібному стилі' },
  speaking: { A1: 'повідомляєте прості факти про себе', A2: 'описуєте повсякденні речі простими реченнями', B1: 'розповідаєте про події та пояснюєте свій вибір', B2: 'докладно викладаєте та захищаєте думку', C1: 'говорите гнучко й точно про складні теми', C2: 'передаєте найтонші відтінки значення' },
  grammar: { A1: 'вживаєте кілька базових конструкцій', A2: 'вживаєте прості часи й порівняння', B1: 'переважно контролюєте поширені конструкції', B2: 'впевнено будуєте складні речення', C1: 'точно вживаєте складні й формальні конструкції', C2: 'повністю контролюєте рідкісні конструкції' },
  vocabulary: { A1: 'знаєте найпотрібніші слова', A2: 'маєте запас слів для побутових ситуацій', B1: 'маєте достатньо слів для знайомих тем', B2: 'маєте широкий запас і знаєте сталі вирази', C1: 'добираєте точні та ідіоматичні слова', C2: 'володієте рідкісними словами й відтінками' },
}
const practice: Record<Skill, string[]> = {
  reading: ['Щодня читайте короткий текст свого рівня й формулюйте його головну думку одним реченням.', 'Раз на тиждень читайте статтю трохи вищого рівня. Виписуйте слова, що показують ставлення автора: yet, hardly, merely.'],
  listening: ['Слухайте уривок до однієї хвилини, записуйте почуте й звіряйте з текстом.', 'Слухайте інтерв’ю без субтитрів і після кожної відповіді коротко переказуйте її вголос.'],
  writing: ['Двічі на тиждень пишіть 80 слів за планом: думка, причина, приклад. Наступного дня виправляйте текст.', 'Пишіть коротке есе з одним запереченням до власної думки й просіть викладача перевірити логіку.'],
  speaking: ['Щодня записуйте хвилинну відповідь на просте питання, прослуховуйте її та записуйте вдруге.', 'Готуйте хвилинний виступ із думкою, прикладом і відповіддю на можливе заперечення.'],
  grammar: ['Випишіть помилки з цього звіту й складіть по три власні речення з кожною правильною конструкцією.', 'Перетворюйте речення: активний стан на пасивний, пряму мову на непряму, реальну умову на нереальну.'],
  vocabulary: ['Вивчайте по п’ять слів на день у цілих фразах, а не окремо, і повторюйте їх через день і через тиждень.', 'Записуйте сталі сполучення (raise concerns, meet a target) і вживайте три нові у письмі щотижня.'],
}
const list = (values: string[]) => new Intl.ListFormat('uk', { type: 'conjunction' }).format(values)
const weights: Record<Skill, number> = { reading: .2, listening: .2, writing: .2, speaking: .2, grammar: .1, vocabulary: .1 }

export type OpenResult = OpenGrade & { position: number | null; reason?: string }

export function buildReport(input: { responses: EngineResponse[]; mistakes: Mistake[]; open: OpenResult[]; plannedOpen: number; finished: boolean }): Report {
  const { responses, mistakes, open } = input
  const objective = estimate(responses)
  const criterion = (name: 'grammar' | 'vocabulary') => openAbility(open.flatMap(grade => grade.criteria[name] ? [levels.indexOf(grade.criteria[name])] : []))
  const count = (skill: Skill) => responses.filter(response => response.item.skill === skill).length

  const abilities = Object.fromEntries(skills.map((skill): [Skill, Ability | null] => {
    if (openSkills.includes(skill as OpenSkill)) {
      return [skill, openAbility(open.flatMap(grade => grade.skill === skill && grade.position !== null ? [grade.position] : []))]
    }
    // A single answer says little about a skill. Report a level only with some direct evidence.
    const direct = count(skill) >= 2 ? objective[skill as ObjectiveSkill] : null
    return [skill, skill === 'grammar' || skill === 'vocabulary' ? combine(direct, criterion(skill)) : direct]
  })) as Record<Skill, Ability | null>

  const measured = skills.filter(skill => abilities[skill])
  const total = measured.reduce((sum, skill) => sum + weights[skill], 0)
  const complete = input.finished && measured.length === skills.length && open.filter(grade => grade.position !== null).length === input.plannedOpen
  const overall: Ability | null = measured.length ? {
    theta: measured.reduce((sum, skill) => sum + weights[skill] * abilities[skill]!.theta, 0) / total,
    // Skills share one test taker and one scoring model, so their errors are not independent. The floor reflects that.
    se: Math.max(complete ? .3 : .45, Math.sqrt(measured.reduce((sum, skill) => sum + (weights[skill] * abilities[skill]!.se) ** 2, 0)) / total),
  } : null

  const describe = (skill: Skill): SkillReport => {
    const ability = abilities[skill]
    const evidence = count(skill) + open.filter(grade => grade.position !== null && (grade.skill === skill || skill === 'grammar' || skill === 'vocabulary')).length
    if (!ability) {
      const unavailable = open.some(grade => grade.skill === skill && grade.reason === 'unavailable')
      return { level: null, score: null, low: null, high: null, confidence: 'low', evidence,
        feedback: unavailable ? 'Автоматичне оцінювання було недоступне. Відповіді має переглянути викладач.' : 'Для оцінки цієї навички бракує відповідей.' }
    }
    const level = toLevel(ability.theta)
    return { level, score: toScore(ability.theta), low: toLevel(ability.theta - 1.28 * ability.se), high: toLevel(ability.theta + 1.28 * ability.se),
      confidence: confidenceOf(ability), evidence, feedback: `На цьому рівні ви ${canDo[skill][level]}.` }
  }
  const details = Object.fromEntries(skills.map(skill => [skill, describe(skill)])) as Record<Skill, SkillReport>

  const level = overall && toLevel(overall.theta)
  const index = level ? levels.indexOf(level) : 0
  const ranked = [...measured].sort((a, b) => abilities[b]!.theta - abilities[a]!.theta)
  const supporting = ranked.filter(skill => levels.indexOf(details[skill].level!) >= index)
  const below = ranked.filter(skill => levels.indexOf(details[skill].level!) < index).reverse()
  const spread = ranked.length > 1 ? abilities[ranked[0]]!.theta - abilities[ranked.at(-1)!]!.theta : 0
  let confidence: Confidence = overall ? confidenceOf(overall) : 'low'
  if (confidence === 'high' && (!complete || spread > 1.5)) confidence = 'medium'

  const explanation: string[] = []
  if (overall && level) {
    explanation.push(`Орієнтовний рівень ${level}: зважене середнє навичок дає ${toScore(overall.theta)} зі 100, а діапазон ${level} починається з ${Math.round(index / 6 * 100)}.`)
    if (supporting.length) explanation.push(`Цей рівень підтверджують ${list(supporting.map(skill => `${skillNames[skill].toLowerCase()} (${details[skill].level})`))}.`)
    explanation.push(below.length
      ? `Нижче за загальний рівень ${list(below.map(skill => `${skillNames[skill].toLowerCase()} (${details[skill].level})`))}.`
      : 'Жодна оцінена навичка не відстає від загального рівня.')
    const [low, high] = [toLevel(overall.theta - 1.28 * overall.se), toLevel(overall.theta + 1.28 * overall.se)]
    explanation.push(low === high
      ? `Похибка вимірювання не виводить результат за межі ${level}.`
      : `З урахуванням похибки справжній рівень може бути від ${low} до ${high}.`)
    if (spread > 1.5) explanation.push('Навички помітно відрізняються, тому один загальний рівень описує вас лише приблизно. Орієнтуйтеся на окремі оцінки.')
  } else explanation.push('Відповідей замало, щоб визначити рівень.')
  const missing = skills.filter(skill => !abilities[skill])
  if (missing.length) explanation.push(`Без оцінки залишилися ${list(missing.map(skill => skillNames[skill].toLowerCase()))}, тому результат частковий.`)

  const weakest = [...ranked].reverse().slice(0, 2)
  const next = level && level !== 'C2' ? levels[index + 1] : null
  const target = (skill: Skill) => next && levels.indexOf(details[skill].level!) <= index
    ? `${skillNames[skill]}: зараз ${details[skill].level}. Для ${next} потрібно, щоб ви впевнено ${canDo[skill][next]}.` : null
  const strengths = ranked.slice(0, 2).map(skill => `${skillNames[skill]} (${details[skill].level}): ви ${canDo[skill][details[skill].level!]}.`)
  const mistakesIn = (skill: Skill) => mistakes.filter(mistake => mistake.skill === skill).length
  const weaknesses = weakest.filter(skill => !ranked.slice(0, 2).includes(skill)).map(skill =>
    `${skillNames[skill]} (${details[skill].level})${mistakesIn(skill) ? `: завдань із помилками — ${mistakesIn(skill)}` : ''}.`)
  const lowCriteria = criteria.filter(name => {
    const values = open.flatMap(grade => grade.criteria[name] ? [levels.indexOf(grade.criteria[name])] : [])
    return values.length > 1 && values.reduce((sum, value) => sum + value, 0) / values.length < index - .5
  })
  if (lowCriteria.includes('coherence')) weaknesses.push('Зв’язність: думки варто чіткіше поєднувати між собою.')
  if (lowCriteria.includes('task')) weaknesses.push('Виконання завдання: деякі пункти відповіді не розкрито.')

  return {
    version: 2, level, score: overall && toScore(overall.theta),
    low: overall && toLevel(overall.theta - 1.28 * overall.se), high: overall && toLevel(overall.theta + 1.28 * overall.se),
    confidence, basis: complete ? 'complete' : 'partial', skills: details, explanation, strengths, weaknesses,
    nextLevel: next ? { level: next, steps: weakest.flatMap(skill => target(skill) ?? []) } : null,
    recommendations: weakest.map(skill => practice[skill][levels.indexOf(details[skill].level!) >= 3 ? 1 : 0]),
    mistakes, open: open.map(({ position: _position, reason: _reason, ...grade }) => grade),
  }
}
