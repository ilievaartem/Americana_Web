export type EngineSkill = 'reading' | 'listening' | 'grammar' | 'vocabulary'
export type EngineItem = { id: string; skill: EngineSkill; format: string; a: number; b: number; c: number; topic: string }
export type EngineResponse = { item: EngineItem; credit: number } // credit in [0,1]; skipped = 0
export type Ability = { theta: number; se: number }
export type EngineLimits = { min: number; max: number; targetSe: number }

const SKILLS: readonly EngineSkill[] = ['reading', 'listening', 'grammar', 'vocabulary']

// Population facts. Correlated skills are modelled as one general level plus an independent deviation per skill,
// so evidence on one skill informs the others without ever forcing them to be equal.
const MEAN = -0.3
const SD = 1.2
const CORRELATION = 0.75
const GENERAL_SD = SD * Math.sqrt(CORRELATION)
const SKILL_SD = SD * Math.sqrt(1 - CORRELATION)

// Expected error of the expert difficulties. Ignoring it would make every reported se too small.
const DIFFICULTY_SD = 0.4

// A fractional credit proves the item had several scored parts, so it says more than one right/wrong answer.
// 2 is deliberately cautious: the parts share one text and one uncertain difficulty.
const PARTIAL_CREDIT_WEIGHT = 2

// Exposure control: any item with at least this share of the best item's information may be drawn. Always taking the
// best would show nearly every student the same few items. Raise it for precision, lower it for more varied tests.
const MIN_EFFICIENCY = 0.35
// How many previous items a new topic should differ from.
const TOPIC_MEMORY = 3

// 0.25 steps are fine for posteriors whose sd stays above about 0.3; six logits either side covers all-right and all-wrong.
const GRID = Array.from({ length: 49 }, (_, i) => -6 + i * 0.25)
// The general level is smoother than a single skill, so half the resolution gives the same answers in half the time.
const GENERAL_GRID = GRID.filter((_, i) => i % 2 === 0)
const GENERAL_PRIOR = GENERAL_GRID.map((g) => gaussian(g, MEAN, GENERAL_SD))
const SKILL_GIVEN_GENERAL = GENERAL_GRID.map((g) => normalize(GRID.map((theta) => gaussian(theta, g, SKILL_SD))))

function gaussian(x: number, mean: number, sd: number): number {
  return Math.exp(-0.5 * ((x - mean) / sd) ** 2)
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0)
}

function normalize(weights: number[]): number[] {
  const total = sum(weights)
  return weights.map((weight) => weight / total)
}

function clamp(value: number, low: number, high: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback
}

/** Success probability and Fisher information at theta, averaged over the uncertainty of b. */
function respond(item: EngineItem, theta: number): { p: number; information: number } {
  // One malformed item must not turn a whole report into NaN.
  const a = clamp(item.a, 0.1, 3, 1)
  const b = clamp(item.b, -4, 4, 0)
  const c = clamp(item.c, 0, 0.9, 0.25)
  // With the 1.7 constant the logistic is almost a normal ogive, so averaging over a normal b just flattens the slope.
  const slope = (1.7 * a) / Math.sqrt(1 + (a * DIFFICULTY_SD) ** 2)
  const logistic = 1 / (1 + Math.exp(-slope * (theta - b)))
  // The margin keeps log(0) out when c is 0 and theta is far from b.
  const p = clamp(c + (1 - c) * logistic, 1e-9, 1 - 1e-9, 0.5)
  const derivative = (1 - c) * slope * logistic * (1 - logistic)
  return { p, information: derivative ** 2 / (p * (1 - p)) }
}

function likelihood(responses: EngineResponse[]): number[] {
  const logs = GRID.map(() => 0)
  for (const response of responses) {
    const credit = clamp(response.credit, 0, 1, 0)
    const weight = credit > 0 && credit < 1 ? PARTIAL_CREDIT_WEIGHT : 1
    GRID.forEach((theta, i) => {
      const { p } = respond(response.item, theta)
      logs[i] += weight * (credit * Math.log(p) + (1 - credit) * Math.log(1 - p))
    })
  }
  // Rescaling by the maximum prevents underflow to all zeros after many answers.
  const best = Math.max(...logs)
  return logs.map((log) => Math.exp(log - best))
}

/** Exact posterior of each skill on the grid, given the answers to all four skills. */
function posteriors(responses: EngineResponse[]): Record<EngineSkill, number[]> {
  const likelihoods = SKILLS.map((skill) => likelihood(responses.filter((response) => response.item.skill === skill)))
  // evidence[s][g]: how well general level g explains the answers in skill s.
  const evidence = likelihoods.map((values) =>
    SKILL_GIVEN_GENERAL.map((conditional) => sum(conditional.map((weight, i) => weight * values[i]))),
  )
  const entries = SKILLS.map((skill, s) => {
    // The skill's own evidence is left out here because its likelihood enters below; using both would count it twice.
    const general = GENERAL_PRIOR.map((prior, g) => evidence.reduce((w, e, other) => (other === s ? w : w * e[g]), prior))
    const density = GRID.map((_, i) => likelihoods[s][i] * sum(general.map((w, g) => w * SKILL_GIVEN_GENERAL[g][i])))
    return [skill, normalize(density)] as const
  })
  return Object.fromEntries(entries) as Record<EngineSkill, number[]>
}

function summarize(posterior: number[]): Ability {
  const theta = sum(posterior.map((weight, i) => weight * GRID[i]))
  const variance = sum(posterior.map((weight, i) => weight * (GRID[i] - theta) ** 2))
  return { theta, se: Math.sqrt(variance) }
}

/** Posterior mean and sd per skill. With no answers this is the population prior. */
export function estimate(responses: EngineResponse[]): Record<EngineSkill, Ability> {
  const posterior = posteriors(responses)
  const entries = SKILLS.map((skill) => [skill, summarize(posterior[skill])] as const)
  return Object.fromEntries(entries) as Record<EngineSkill, Ability>
}

function pickRandom<T>(values: T[], rng: () => number): T {
  // Clamped so that an rng returning exactly 1 cannot index past the end.
  return values[Math.floor(clamp(rng(), 0, 1 - 1e-9, 0) * values.length)]
}

/** The least-tested skill, then the least certain one: a large se alone must not let one skill eat the test. */
function pickSkill(
  candidates: EngineItem[],
  responses: EngineResponse[],
  ability: Record<EngineSkill, Ability>,
  rng: () => number,
): EngineSkill {
  const count = (skill: EngineSkill) => responses.filter((response) => response.item.skill === skill).length
  const available = SKILLS.filter((skill) => candidates.some((item) => item.skill === skill))
  const fewest = Math.min(...available.map(count))
  const leastTested = available.filter((skill) => count(skill) === fewest)
  const largestSe = Math.max(...leastTested.map((skill) => ability[skill].se))
  // The tolerance makes equal skills a real tie, so tests do not all open with the same skill.
  return pickRandom(leastTested.filter((skill) => ability[skill].se > largestSe - 1e-6), rng)
}

/** Next item to ask, or null when the objective part should stop. */
export function nextItem(input: {
  responses: EngineResponse[]
  pool: EngineItem[]
  seen: ReadonlySet<string>
  limits: EngineLimits
  rng: () => number
}): EngineItem | null {
  const { responses, pool, seen, limits, rng } = input
  if (responses.length >= limits.max) return null

  const used = new Set(responses.map((response) => response.item.id))
  const unused = pool.filter((item) => SKILLS.includes(item.skill) && !used.has(item.id))
  const unseen = unused.filter((item) => !seen.has(item.id))
  const candidates = unseen.length > 0 ? unseen : unused
  if (candidates.length === 0) return null

  const ability = estimate(responses)
  if (responses.length >= limits.min && SKILLS.every((skill) => ability[skill].se <= limits.targetSe)) return null

  const skill = pickSkill(candidates, responses, ability, rng)
  const rated = candidates
    .filter((item) => item.skill === skill)
    .map((item) => ({ item, value: respond(item, ability[skill].theta).information }))
  const best = Math.max(...rated.map(({ value }) => value))
  const efficient = rated.filter(({ value }) => value >= MIN_EFFICIENCY * best).map(({ item }) => item)

  const lastFormat = responses.at(-1)?.item.format
  const recentTopics = new Set(responses.slice(-TOPIC_MEMORY).map((response) => response.item.topic))
  const newFormat = efficient.filter((item) => item.format !== lastFormat)
  const newBoth = newFormat.filter((item) => !recentTopics.has(item.topic))
  const varied = [newBoth, newFormat, efficient].find((items) => items.length > 0) ?? efficient
  return pickRandom(varied, rng)
}
