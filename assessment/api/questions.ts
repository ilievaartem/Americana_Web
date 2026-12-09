import type { Level, ObjectiveSkill, Task } from '../shared/assessment'

export type ObjectiveQuestion = {
  task: Task & { skill: ObjectiveSkill }
  level: Level
  key: number | string
}

function reading(id: string, level: Level, passage: string, prompt: string, options: string[], key: number): ObjectiveQuestion {
  return { task: { id, kind: 'choice', skill: 'reading', passage, prompt, options }, level, key }
}

const dictationKeys = {
  'listen-o2': 'Tracing rivers to their fountains makes the most charming of travels.',
  'listen-f1': 'She had no companion near her.',
  'listen-h1': 'He gave the discussion up with a slight shrug of the shoulders.',
  'listen-h3': 'The suggestion he had laughed at was not so entirely foolish as he had been pleased to consider it.',
} as const

function listening(id: string, level: Level, prompt: string, options: string[], key: number): ObjectiveQuestion {
  return { task: { id, kind: 'choice', skill: 'listening', prompt, options, audioSrc: '/media/' + id + '.wav' }, level, key }
}

function dictation(id: keyof typeof dictationKeys, level: Level): ObjectiveQuestion {
  return {
    task: { id, kind: 'dictation', skill: 'listening', prompt: 'Type the sentence you hear.', audioSrc: '/media/' + id + '.wav' },
    level,
    key: dictationKeys[id],
  }
}

export const opening = [
  reading('read-o1', 'A1', 'The pool opens at seven. On Sunday it closes at three. Please bring a towel.',
    'What should visitors bring?', ['A ticket', 'A towel', 'A sandwich', 'A bottle'], 1),
  reading('read-o2', 'A2', 'Sam, I have your library book. I will leave it with the receptionist this afternoon. The building is closed tomorrow, so please pick it up today if you need it for class.',
    'Why might Sam need to collect the book today?', ['It is due tomorrow.', 'The receptionist needs it.', 'The building will be closed tomorrow.', 'The class meets at the library.'], 2),
  reading('read-o3', 'B1', 'The library introduced a space for group work. Some readers worried that it would make the building noisier. After the trial, the staff kept the group space, but moved it downstairs and turned the upper floor into a quiet area.',
    'How did the library respond to the concern?', ['It opened later in the day.', 'It removed all the group tables.', 'It introduced a fee for large groups.', 'It created separate areas for different kinds of work.'], 3),
  listening('listen-o1', 'A2', 'Who was waiting for the man when he returned?', ['A messenger', 'A police officer', 'A waiter', 'A friend'], 0),
  dictation('listen-o2', 'B1'),
  listening('listen-o3', 'B1', 'Why had people stopped exchanging friendly words?', ['They spoke different languages.', 'They no longer trusted one another.', 'There were fewer travellers.', 'They had replaced talking with letters.'], 1),
]

export const foundation = [
  reading('read-f1', 'A1', 'The bus leaves in ten minutes. Tickets are available from the driver. Children under five travel free.',
    'Where can passengers buy a ticket?', ['At the café', 'In a shop', 'From the driver', 'On a train'], 2),
  reading('read-f2', 'A2', 'Free bike checks are available on Saturday. A mechanic will look at your brakes and tyres. The team cannot repair broken parts during a check, but can suggest a nearby repair shop.',
    'What can the team do if a part is broken?', ['Suggest somewhere to have it repaired.', 'Replace it during the check.', 'Sell a new bicycle.', 'Offer a free bus ticket.'], 0),
  reading('read-f3', 'B1', 'Mia joined the choir because her colleague kept inviting her. At first she expected to stay for only one term. A year later she was still singing, mostly because the weekly rehearsals gave her a reason to leave work on time and meet people outside the office.',
    'What mainly persuaded Mia to keep attending?', ['Her colleague insisted.', 'She planned to become a professional singer.', 'She was paid to perform.', 'She enjoyed the change to her weekly routine.'], 3),
  dictation('listen-f1', 'A1'),
  listening('listen-f2', 'A2', 'Which animals could people see around them?', ['Seals and penguins', 'Whales and dolphins', 'Whales and sharks', 'Sharks and turtles'], 2),
  listening('listen-f3', 'B1', 'What did Stevie take with him when he left the kitchen?', ['His drawing', 'A book', 'His dinner', 'A chair'], 0),
]

export const challenge = [
  reading('read-h1', 'B2', 'A trial of a four-day workweek kept each person’s pay unchanged. Most teams met their targets, but customer-support teams saw longer queues on Fridays. Management extended the trial on the condition that support staff staggered their days off.',
    'What was the condition for extending the trial?', ['Managers had to take Fridays off.', 'Support staff had to cover different days.', 'All teams had to reduce pay.', 'The company had to shorten its opening hours.'], 1),
  reading('read-h2', 'C1', 'When a neighbourhood garden proved popular, the council called it a model for unused land across the city. That conclusion overlooks the unusual number of volunteers already living nearby. Other districts could benefit from gardens, but may need paid coordinators to reach the same result.',
    'Which view best represents the author?', ['The project has no useful lessons for other districts.', 'Paid coordinators would discourage current volunteers.', 'Popularity makes volunteer participation irrelevant.', 'Replication depends partly on resources that vary by district.'], 3),
  reading('read-h3', 'C2', 'The archive’s decision to digitise letters was presented as an act of preservation. Yet by indexing words and dates while omitting changes in handwriting, the project unintentionally made one kind of history easier to tell at the expense of another. Its choices were practical, but hardly neutral.',
    'What is the author’s central reservation?', ['Indexed letters are more expensive to preserve than paper copies.', 'The staff deliberately tried to misrepresent the letters.', 'Technical choices affect which historical evidence readers notice.', 'Handwriting should replace word searches in every archive.'], 2),
  dictation('listen-h1', 'B2'),
  listening('listen-h2', 'C1', 'How does the narrator contrast these glaciers with those in Alaska?', ['These are rugged and broken, while the Alaskan ones wind through valleys like rivers.', 'These extend to the sea, while the Alaskan ones stay in the mountains.', 'These are still forming, while the Alaskan ones have stopped moving.', 'These contain clearer ice, while the Alaskan ones contain more rock.'], 0),
  dictation('listen-h3', 'C1'),
]

export const vocabulary: ObjectiveQuestion[] = [
  { task: {
    id: 'read-odd-word', kind: 'choice', skill: 'reading', format: 'odd-word',
    prompt: 'Which word does not belong with the others?',
    options: ['April', 'June', 'Saturday', 'October'],
  }, level: 'A1', key: 2 },
  { task: {
    id: 'read-word-context', kind: 'choice', skill: 'reading', format: 'word-in-context',
    passage: 'The new timetable is flexible: if the late train is full, passengers can take an earlier one with the same ticket.',
    prompt: 'What does “flexible” mean in this sentence?',
    options: ['It changes every hour.', 'It allows people to change their plans.', 'It costs extra to use.', 'It applies only to one train.'],
  }, level: 'B1', key: 1 },
  { task: {
    id: 'read-real-word', kind: 'choice', skill: 'reading', format: 'real-word',
    prompt: 'Which of these is a real English word?',
    options: ['sharven', 'drinnel', 'gomble', 'reliable'],
  }, level: 'A2', key: 3 },
]

export const writing: Array<{ task: Task; context?: string }> = [
  { task: { id: 'write-email', kind: 'writing', skill: 'writing', guidance: '50–90 слів',
    prompt: 'You signed up for an evening course, but your work schedule has changed. Write to the school. Explain the problem, ask for a different time, and suggest two possible days.' } },
  { task: { id: 'write-opinion', kind: 'writing', skill: 'writing', guidance: '100–160 слів',
    prompt: 'Some towns are replacing car parking spaces with seating and trees. Do you think this is a good idea where you live? Give reasons, an example, and one possible drawback.' } },
  { task: {
    id: 'write-photo', kind: 'writing', skill: 'writing', format: 'photo-description',
    prompt: 'Describe the photograph for someone who cannot see it. Mention at least two details you can see, then explain what you think might happen next.',
    imageSrc: '/media/station-platform.webp',
    imageAlt: 'Фотографія залізничної платформи для письмового опису.',
    guidance: '50–90 слів',
  }, context: 'People stand, talk, and walk along a railway platform. A dark rolling suitcase, curved tracks, a tall arched roof, signs, a clock, and a timetable display are visible. Accept plausible descriptions, alternative observed details, and clearly signalled inferences about what may happen next. No fixed phrasing is required.' },
]

export const speaking: Array<{ task: Task; context?: string }> = [
  { task: {
    id: 'speak-photo', kind: 'speaking', skill: 'speaking',
    prompt: 'Describe the photograph. Say what is happening, mention two details, and explain what might happen next.',
    imageSrc: '/media/community-market.webp',
    imageAlt: 'Фотографія для усного опису.',
    guidance: 'До 60 секунд. Говоріть англійською.',
  }, context: 'The photo shows shoppers at an outdoor produce stall, with crates of oranges, green produce, onions, and potatoes, and handwritten price signs. Judge relevance and specificity. Allow plausible interpretations and do not require a fixed answer.' },
  { task: {
    id: 'speak-opinion', kind: 'speaking', skill: 'speaking',
    prompt: 'Would you rather learn a new skill alone or with a group? Explain your choice, give a specific example, and describe a situation in which the other option might work better.',
    guidance: 'До 60 секунд. Говоріть англійською.',
  } },
]
