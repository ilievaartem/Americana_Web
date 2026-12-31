import type { Level } from '../../shared/assessment'
import type { BankItem } from './types'

const media = '/media/'
const listen = (id: string, level: Level, topic: string, prompt: string, options: string[], why: string): BankItem =>
  ({ id, level, topic, skill: 'listening', format: 'listening', kind: 'choice', prompt, options, audio: media + id + '.wav', why })
const dictation = (id: string, level: Level, topic: string, sentence: string, extension = 'mp3'): BankItem =>
  ({ id, level, topic, skill: 'listening', format: 'dictation', kind: 'text', prompt: 'Type the sentence you hear.',
    accepted: [sentence], audio: media + id + '.' + extension, why: 'Порівняйте свій запис із повним реченням і знайдіть слова, які не розчули.' })
/** Every part is one line of a conversation. The student hears it and picks the best reply. */
const talk = (id: string, level: Level, topic: string, scene: string, why: string, ...turns: [string, string[]][]): BankItem =>
  ({ id, level, topic, skill: 'listening', format: 'interactive-listening', kind: 'multipart', prompt: scene, why,
    parts: turns.map(([, options], index) => ({ prompt: 'Choose the best reply.', options, audio: `${media}${id}-${index + 1}.mp3` })) })

/** Spoken lines behind the interactive listening items, used only to synthesise audio. */
export const talkLines: Record<string, string[]> = {
  'talk-a1-shop': ['Hello! Can I help you?', 'We have blue and green. Which colour would you like?', 'It is twelve euros. Do you want a bag?'],
  'talk-a1-class': ['Hi, I am Sara. Are you new here?', 'Where are you from?', 'The lesson starts at nine. Shall we go in?'],
  'talk-a2-doctor': ['Good morning. I am afraid the doctor is running about twenty minutes late today.', 'You can wait here, or I could give you an appointment tomorrow morning instead.', 'Fine. Have you changed your address since your last visit?'],
  'talk-a2-dinner': ['I was going to cook tonight, but I forgot to buy anything. What shall we do?', 'We had pizza on Monday. How about something lighter this time?', 'Good idea. Could you phone them while I finish this email?'],
  'talk-b1-project': ['I have just read your part of the report. It is clear, but it is nearly twice as long as we agreed.', 'I would rather not lose the examples, because the client asked for them. Is there anything else you could shorten?', 'That would work. When do you think I could see the new version?'],
  'talk-b1-landlord': ['You left a message about the heating. Is it not working at all, or is it just slow to warm up?', 'I can send somebody on Thursday, but they can only give me a time between eight and one.', 'If you leave a key with the neighbour, you would not have to stay at home. Would you be comfortable with that?'],
  'talk-b2-budget': ['Before we go any further, I should say that the training budget has been frozen until April.', 'I am not saying the course is not worthwhile. I just cannot justify it when three other teams have been turned down.', 'Suppose we ran a shorter version ourselves. Would that cover what your team actually needs?'],
  'talk-b2-supervisor': ['Your argument is convincing on the whole, though I kept wondering why you had left out the two studies that contradict it.', 'Leaving them out on the grounds that they are small will not satisfy an examiner, I am afraid.', 'Exactly. Two paragraphs ought to do it. Do you want to run them past me before you submit?'],
  'talk-c1-interview': ['You describe the merger as a success, and yet a third of the staff had gone within a year. How do you square those two things?', 'With respect, saying that people leave after any merger rather sidesteps the question.', 'So if you were advising a company in the same position today, what would you insist on from the outset?'],
  'talk-c2-editor': ['I have no quarrel with the substance. It is the opening I would think twice about: it rather gives the game away.', 'Quite. Though if you bury it too deep, you risk readers feeling they have been strung along.', 'I would not lose sleep over the length, mind you. If it earns its keep, it can stay.'],
}

export const listening: BankItem[] = [
  dictation('listen-f1', 'A1', 'people', 'She had no companion near her.', 'wav'),
  listen('listen-o1', 'A2', 'people', 'Who was waiting for the man when he returned?', ['A messenger', 'A police officer', 'A waiter', 'A friend'], 'На початку уривка названо того, хто чекав: messenger.'),
  listen('listen-f2', 'A2', 'nature', 'Which animals could people see around them?', ['Whales and sharks', 'Seals and penguins', 'Whales and dolphins', 'Sharks and turtles'], 'Мовець називає китів і акул.'),
  dictation('listen-o2', 'B1', 'nature', 'Tracing rivers to their fountains makes the most charming of travels.', 'wav'),
  listen('listen-o3', 'B1', 'people', 'Why had people stopped exchanging friendly words?', ['They no longer trusted one another.', 'They spoke different languages.', 'There were fewer travellers.', 'They had replaced talking with letters.'], 'Причина в уривку: люди перестали довіряти одне одному.'),
  listen('listen-f3', 'B1', 'home', 'What did Stevie take with him when he left the kitchen?', ['His drawing', 'A book', 'His dinner', 'A chair'], 'Стіві забирає свій малюнок.'),
  dictation('listen-h1', 'B2', 'people', 'He gave the discussion up with a slight shrug of the shoulders.', 'wav'),
  listen('listen-h2', 'C1', 'nature', 'How does the narrator contrast these glaciers with those in Alaska?', ['These are rugged and broken, while the Alaskan ones wind through valleys like rivers.', 'These extend to the sea, while the Alaskan ones stay in the mountains.', 'These are still forming, while the Alaskan ones have stopped moving.', 'These contain clearer ice, while the Alaskan ones contain more rock.'], 'Оповідач порівнює форму: уривчасті льодовики тут і звивисті, як річки, на Алясці.'),
  dictation('listen-h3', 'C1', 'people', 'The suggestion he had laughed at was not so entirely foolish as he had been pleased to consider it.', 'wav'),

  dictation('dict-a1-bus', 'A1', 'transport', 'The bus stops near my house.'),
  dictation('dict-a1-lunch', 'A1', 'food', 'We have lunch at one o’clock.'),
  dictation('dict-a2-keys', 'A2', 'home', 'I think I left my keys on the kitchen table.'),
  dictation('dict-a2-film', 'A2', 'leisure', 'The film was longer than we expected.'),
  dictation('dict-b1-meeting', 'B1', 'work', 'If the meeting finishes early, I will give you a call.'),
  dictation('dict-b2-permit', 'B2', 'work', 'They would have started building sooner if the permit had arrived.'),
  dictation('dict-b2-prices', 'B2', 'consumer', 'Despite the rise in prices, demand has hardly fallen at all.'),
  dictation('dict-c1-review', 'C1', 'work', 'Not until the figures were reviewed did anyone notice the discrepancy.'),
  dictation('dict-c2-critics', 'C2', 'culture', 'However ingenious the premise, the novel buckles under the weight of its own allusions.'),
  dictation('dict-c2-treaty', 'C2', 'history', 'The concession, such as it was, came too late to forestall the treaty’s unravelling.'),

  talk('talk-a1-shop', 'A1', 'shopping', 'You are in a clothes shop. Listen to the assistant and reply.',
    'У кожній репліці є питання: про допомогу, колір і пакет. Відповідь має стосуватися саме його.',
    ['help', ['Yes, please. I need a T-shirt.', 'I am a student.', 'It is very late.', 'No, she cannot.']],
    ['colour', ['Blue, please.', 'Two, please.', 'It is large.', 'Yes, it is.']],
    ['bag', ['No, thank you.', 'At six o’clock.', 'I like the bus.', 'They are green.']]),
  talk('talk-a1-class', 'A1', 'study', 'It is your first day at a language school. Listen to another student and reply.',
    'Зверніть увагу на питальні слова й запрошення «Shall we…?».',
    ['new', ['Yes, this is my first day.', 'Yes, it is old.', 'No, he is a teacher.', 'It is nine euros.']],
    ['from', ['I am from Ukraine.', 'I am going home.', 'It is from my mother.', 'I live with a friend.']],
    ['go in', ['Yes, let’s go.', 'Yes, it was good.', 'I started last year.', 'No, it is not a school.']]),
  talk('talk-a2-doctor', 'A2', 'health', 'You are at a health centre. Listen to the receptionist and reply.',
    '«Running late» означає запізнення. Далі пропонують вибір і ставлять питання про адресу.',
    ['late', ['That is all right. I am not in a hurry.', 'Yes, I run every morning.', 'I was here twenty years ago.', 'He is a very good doctor, thanks to you.']],
    ['choice', ['I would prefer to wait, thank you.', 'I waited yesterday, thank you.', 'Tomorrow was better.', 'Yes, I gave it to you.']],
    ['address', ['No, it is still the same.', 'Yes, I like visiting.', 'No, I came by car.', 'It is next to the window.']]),
  talk('talk-a2-dinner', 'A2', 'food', 'You are at home with your flatmate. Listen and reply.',
    'Репліки пов’язані: забули продукти, потрібна легша страва, треба зателефонувати до закладу.',
    ['tonight', ['Why don’t we order something?', 'I cooked it last night, didn’t you?', 'You should buy a new kitchen.', 'I forgot to phone you tomorrow.']],
    ['lighter', ['We could get a salad from the place on the corner.', 'Then turn on the light.', 'I will have the largest pizza.', 'Monday is fine for me.']],
    ['phone', ['Sure. What would you like?', 'I sent it this morning.', 'They phoned me last year.', 'No, it is my phone.']]),
  talk('talk-b1-project', 'B1', 'work', 'A colleague is giving you feedback on a report. Listen and reply.',
    'Колега натякає, що текст треба скоротити, але приклади слід залишити.',
    ['too long', ['Sorry about that. I could cut some of the examples.', 'Thanks. I will make it a bit longer, then.', 'I agree. We should start the report soon.', 'It is clear that nobody has read it.']],
    ['shorten', ['The introduction repeats a lot. I will reduce that instead.', 'Then I will take the examples out.', 'The client has not asked for anything.', 'I would rather lose the client.']],
    ['when', ['You will have it by Wednesday afternoon.', 'I saw it on Wednesday.', 'It took me about three days.', 'Whenever you agreed with it.']]),
  talk('talk-b1-landlord', 'B1', 'home', 'Your landlord calls about a problem in your flat. Listen and reply.',
    'Відповідь має реагувати на уточнення, незручний час і пропозицію з ключем.',
    ['heating', ['It comes on, but the bedroom never gets warm.', 'Yes, I would like it warmer outside.', 'I left it at work, I think.', 'No, I have not left any message for you to heat.']],
    ['time', ['That is a problem, because I have to be at work by nine.', 'Thursday was a good day for it.', 'I will give them eight or one, then.', 'I have already sent somebody the time.']],
    ['key', ['Yes, that would be much easier. I will ask her tonight.', 'Yes, I lost the key last week.', 'No, the chair is comfortable enough.', 'I would, if I had stayed at home.']]),
  talk('talk-b2-budget', 'B2', 'work', 'You want your manager to approve a training course. Listen and reply.',
    'Керівник відмовляє через справедливість щодо інших команд, а не через якість курсу.',
    ['frozen', ['I see. Is there any room for exceptions?', 'Great, so we can book it for March.', 'It was cold in April as well.', 'I have already gone further than that.']],
    ['justify', ['I understand it would look unfair to the others.', 'I am sorry you find the course worthless.', 'Then you should turn down the other teams.', 'I am glad the three teams were accepted.']],
    ['shorter', ['Most of it, provided we keep the practical sessions.', 'No, my team was not covered at the time.', 'Yes, we supposed so as well.', 'It ran for longer than we had expected.']]),
  talk('talk-b2-supervisor', 'B2', 'study', 'Your supervisor comments on your dissertation. Listen and reply.',
    '«Ought to do it» означає «цього вистачить», а «run past me» — показати перед поданням.',
    ['left out', ['I thought their samples were too small to matter.', 'Thank you. I was sure nobody would contradict it.', 'I wondered why you had left them out, too.', 'I will leave the hole in the argument, then.']],
    ['examiner', ['So I should mention them and explain why I give them less weight.', 'So I should find an examiner who is satisfied.', 'So I should make the studies larger.', 'So I should leave them out after all.']],
    ['paragraphs', ['Yes, please. I could send them to you tomorrow.', 'No, I prefer running in the morning.', 'Yes, you submitted them already.', 'No, two paragraphs would not be allowed to.']]),
  talk('talk-c1-interview', 'C1', 'work', 'You are a former director answering a journalist. Listen and reply.',
    'Журналіст указує на суперечність («square those two things») і на ухиляння («sidesteps»).',
    ['square', ['Financially it met its goals, but I accept that the human cost was high.', 'A third of the staff squared it within a year.', 'I would describe it as a success, as you have just agreed.', 'We had two things to square, and neither was the merger.']],
    ['sidesteps', ['That is fair. We underestimated how unsettled people would feel.', 'Thank you. I took great care not to step on anyone.', 'Then let us move aside and take the question later.', 'With respect, nobody has ever left after a merger.']],
    ['advise', ['That staff are told early which jobs are at risk.', 'That I had been advised much earlier.', 'That the outset should be moved to the end.', 'That companies are never in the same position.']]),
  talk('talk-c2-editor', 'C2', 'culture', 'Your editor is discussing an essay you have written. Listen and reply.',
    'Ідіоми: «gives the game away» — передчасно розкриває задум, «strung along» — водити за ніс, «earns its keep» — виправдовує себе.',
    ['opening', ['You mean I should hold the conclusion back a little?', 'You mean the subject itself is wrong?', 'You mean it ought to be more playful?', 'You mean I should give the first copy away?']],
    ['bury', ['So hint at it early and settle it halfway through.', 'So keep it hidden until the final line.', 'So remove it from the essay altogether.', 'So string the readers along for longer.']],
    ['length', ['Good. I was afraid you would ask me to trim the middle section.', 'Good. I will cut it by a third, as you ask.', 'I am sorry that it kept you awake.', 'Then I shall charge more for keeping it.']]),
]
