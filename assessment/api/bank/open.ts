import type { Format, Level } from '../../shared/assessment'
import type { OpenItem } from './types'

type Photo = { name: string; alt: string; context: string }
const photos: Photo[] = [
  { name: 'station-platform', alt: 'залізнична платформа', context: 'People stand, talk and walk along a railway platform. A dark rolling suitcase, curved tracks, a tall arched roof, signs, a clock and a timetable display are visible.' },
  { name: 'community-market', alt: 'ринок просто неба', context: 'Shoppers at an outdoor produce stall with crates of oranges, green produce, onions and potatoes, and handwritten price signs.' },
  { name: 'garden-planting', alt: 'люди працюють у саду', context: 'Two adults and a small girl in red lean over a raised garden bed and work in dark soil. Tomato plants on wooden sticks, a hand tool, a blue watering can, a green hose and a second child in a striped top are visible.' },
  { name: 'park-picnic', alt: 'пікнік у парку', context: 'A group of people sit on a striped blanket and folding chairs on the grass. There is an orange and grey tent with small flags, a woman with a flowered umbrella, a man in a tie, an orange bucket, trees and parked cars.' },
  { name: 'road-buffalo', alt: 'людина на сільській дорозі', context: 'Black and white photo. A person with an open umbrella, a shoulder bag and a long stick walks behind several buffalo on a road. Hills, trees, power lines, clouds and a sign are visible.' },
  { name: 'bakery-dough', alt: 'жінка працює в пекарні', context: 'A smiling woman in a white uniform and gloves stands behind a floury table with many pieces of dough. She weighs dough on old scales. Metal fridges, a machine and bags of flour are behind her.' },
]
const image = (photo: Photo) => ({ src: `/media/${photo.name}.webp`, alt: `Фото для завдання: ${photo.alt}` })
const accept = ' Accept plausible descriptions, other observed details and clearly signalled guesses. No fixed wording is required.'

const write = (id: string, from: Level, to: Level, topic: string, guidance: string, seconds: number, prompt: string): OpenItem =>
  ({ id, skill: 'writing', format: 'open-writing', from, to, topic, guidance, seconds, prompt })
const speak = (id: string, format: Extract<Format, 'extended-speaking' | 'scenario'>, from: Level, to: Level, topic: string, prompt: string, audio?: string): OpenItem =>
  ({ id, skill: 'speaking', format, from, to, topic, prompt, audio, seconds: 150, guidance: 'До 60 секунд. Говоріть англійською.' })

/** Opening lines of the speaking scenarios, used only to synthesise audio. */
export const scenarioLines: Record<string, string> = {
  'scene-cafe': 'Hello! Welcome to the café. What would you like to eat and drink today? And would you like to sit inside or outside?',
  'scene-lost-bag': 'Lost property office, good afternoon. You said you left a bag on the train. Could you describe it, and tell me when and where you last had it?',
  'scene-neighbour': 'Hi. Listen, I know my music was loud last night, but it was my birthday and it only happens once a year. I do not really see what the problem is.',
  'scene-schedule': 'Thanks for joining. As you know, I would like the whole team to start working on Saturdays until the project is finished. Before I announce it, I would like to hear what you honestly think.',
  'scene-funding': 'You have asked us to fund your community project for a second year, although it missed two of its three targets. Persuade me that this would be a sensible use of public money rather than a sentimental one.',
}

export const open: OpenItem[] = [
  ...photos.flatMap((photo): OpenItem[] => [
    { id: `write-photo-${photo.name}`, skill: 'writing', format: 'photo-writing', from: 'A1', to: 'C2', topic: photo.name, seconds: 300,
      prompt: 'Describe the photograph for someone who cannot see it. Mention at least two details, then say what you think might happen next.',
      guidance: '40–90 слів', image: image(photo), context: photo.context + accept },
    { id: `speak-photo-${photo.name}`, skill: 'speaking', format: 'photo-speaking', from: 'A1', to: 'C2', topic: photo.name, seconds: 150,
      prompt: 'Describe the photograph. Say what is happening, mention two details and explain what might happen next.',
      guidance: 'До 60 секунд. Говоріть англійською.', image: image(photo), context: photo.context + accept },
  ]),
  write('write-friend', 'A1', 'A2', 'people', '30–60 слів', 360, 'Write a message to a new friend. Say who you are, where you live, what you like doing, and ask two questions.'),
  write('write-weekend', 'A1', 'A2', 'leisure', '30–60 слів', 360, 'Write about your last weekend. Where were you? Who were you with? What did you do, and did you enjoy it?'),
  write('write-course', 'B1', 'B1', 'study', '70–110 слів', 480, 'You signed up for an evening course, but your work schedule has changed. Write to the school. Explain the problem, ask for a different time and suggest two possible days.'),
  write('write-advice', 'B1', 'B1', 'people', '70–110 слів', 480, 'A friend wants to move to your town and has asked for advice. Describe one advantage and one disadvantage of living there, and say what your friend should do before deciding.'),
  write('write-parking', 'B2', 'B2', 'community', '100–160 слів', 600, 'Some towns are replacing car parking spaces with seating and trees. Do you think this is a good idea where you live? Give reasons, an example and one possible drawback.'),
  write('write-remote', 'B2', 'B2', 'work', '100–160 слів', 600, 'Some people believe that working from home makes teams weaker. To what extent do you agree? Support your view with reasons and an example.'),
  write('write-expert', 'C1', 'C2', 'science', '130–200 слів', 720, '“When experts disagree in public, people lose trust in all of them.” Discuss whether open disagreement does more harm than good, and what experts could do about it.'),
  write('write-tradition', 'C1', 'C2', 'culture', '130–200 слів', 720, '“Preserving a tradition usually means changing it.” How far do you agree? Refer to a tradition you know and consider at least one objection to your view.'),

  speak('speak-day', 'extended-speaking', 'A1', 'A2', 'home', 'Talk about a normal day in your life. What do you do in the morning, in the afternoon and in the evening?'),
  speak('speak-food', 'extended-speaking', 'A1', 'A2', 'food', 'Talk about food you like. What do you eat often? Who cooks it? What food do you not like?'),
  speak('speak-learn', 'extended-speaking', 'B1', 'B2', 'study', 'Would you rather learn a new skill alone or with a group? Explain your choice, give an example and describe a situation in which the other option might work better.'),
  speak('speak-change', 'extended-speaking', 'B1', 'B2', 'people', 'Describe a decision that changed your plans. What happened, how did you feel, and would you make the same decision again?'),
  speak('speak-privacy', 'extended-speaking', 'C1', 'C2', 'technology', 'How much privacy should people be prepared to give up in exchange for convenience? Develop your position and deal with one counterargument.'),
  speak('speak-failure', 'extended-speaking', 'C1', 'C2', 'work', 'People are often told to learn from failure. When is this good advice, and when is it an excuse? Illustrate your answer.'),
  speak('scene-cafe', 'scenario', 'A1', 'A1', 'food', 'You are in a café. Listen to the waiter and answer all the questions.', '/media/scene-cafe.mp3'),
  speak('scene-lost-bag', 'scenario', 'A2', 'A2', 'transport', 'You left your bag on a train. Listen to the assistant and give the information they need.', '/media/scene-lost-bag.mp3'),
  speak('scene-neighbour', 'scenario', 'B1', 'B1', 'home', 'Your neighbour’s music kept you awake. Listen to the neighbour. Explain the problem politely and suggest a solution.', '/media/scene-neighbour.mp3'),
  speak('scene-schedule', 'scenario', 'B2', 'B2', 'work', 'You are in a meeting with your manager. Listen, then respond. Express your concerns tactfully and propose an alternative.', '/media/scene-schedule.mp3'),
  speak('scene-funding', 'scenario', 'C1', 'C2', 'community', 'You are asking a committee for money. Listen to the chairperson and respond to the challenge.', '/media/scene-funding.mp3'),
]
// The grader needs the other speaker's words to judge whether a reply is relevant.
for (const item of open) {
  const line = scenarioLines[item.id]
  if (line) item.context = 'The other speaker says: ' + line
}
