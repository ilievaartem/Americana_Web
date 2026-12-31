import type { Level } from '../../shared/assessment'
import type { BankItem } from './types'

type Tested = 'grammar' | 'vocabulary'
const complete = (skill: Tested, id: string, level: Level, topic: string, passage: string, options: string[], why: string): BankItem =>
  ({ id, level, topic, skill, format: 'sentence-completion', kind: 'choice', prompt: 'Choose the best way to complete the sentence.', passage, options, why })
const correct = (id: string, level: Level, topic: string, passage: string, accepted: string[], why: string): BankItem =>
  ({ id, level, topic, skill: 'grammar', format: 'correction', kind: 'text', passage, accepted, why,
    prompt: 'The sentence contains one mistake. Type the whole sentence correctly.' })
const order = (id: string, level: Level, topic: string, sentence: string, why: string, ...alternatives: string[]): BankItem =>
  ({ id, level, topic, skill: 'grammar', format: 'reconstruction', kind: 'order', prompt: 'Put the words in order to make a sentence.', sentence, alternatives, why })
const words = (id: string, level: Level, real: string[], invented: string[]): BankItem =>
  ({ id, level, topic: 'words', skill: 'vocabulary', format: 'real-word', kind: 'words', prompt: 'Select every real English word.', real, invented,
    why: 'Вигадані слова схожі на справжні за написанням. Якщо сумніваєтеся, не позначайте слово.' })
/** Letters in braces are hidden: "mor{ning}" is shown as "mor" plus four missing letters. */
const gaps = (id: string, level: Level, topic: string, text: string, why: string): BankItem =>
  ({ id, level, topic, skill: 'vocabulary', format: 'gap-fill', kind: 'gaps', prompt: 'Complete the words in the text.', text, why })

export const language: BankItem[] = [
  complete('grammar', 'gram-a1-be', 'A1', 'people', 'My parents ___ teachers.', ['are', 'is', 'am', 'be'], 'Підмет «My parents» у множині, тому потрібно «are».'),
  complete('grammar', 'gram-a1-does', 'A1', 'home', '___ your sister live near you?', ['Does', 'Do', 'Is', 'Has'], 'З «your sister» питання в Present Simple починається з «Does».'),
  complete('grammar', 'gram-a2-past', 'A2', 'travel', 'We ___ our tickets online yesterday.', ['bought', 'buy', 'have bought', 'were buy'], '«Yesterday» вимагає Past Simple: buy — bought.'),
  complete('grammar', 'gram-a2-compare', 'A2', 'transport', 'The train is ___ than the bus, but it costs more.', ['faster', 'fast', 'more fast', 'fastest'], 'Короткий прикметник у порівнянні має закінчення «-er».'),
  complete('grammar', 'gram-b1-since', 'B1', 'work', 'She ___ for this company since 2019.', ['has worked', 'works', 'worked', 'is working'], '«Since» із дією, що триває досі, потребує Present Perfect.'),
  complete('grammar', 'gram-b1-cond', 'B1', 'leisure', 'If it rains tomorrow, we ___ the match indoors.', ['will play', 'would play', 'played', 'had played'], 'Реальна умова: if + Present Simple, далі will.'),
  complete('grammar', 'gram-b2-third', 'B2', 'travel', 'If you had told me about the delay, I ___ a later train.', ['would have caught', 'would catch', 'had caught', 'will have caught'], 'Нереальна умова в минулому: would have + дієприкметник.'),
  complete('grammar', 'gram-b2-passive', 'B2', 'community', 'The old bridge is believed ___ in the eighteenth century.', ['to have been built', 'to be building', 'being built', 'to build'], 'Дія відбулася раніше за «is believed», тому потрібен перфектний пасивний інфінітив.'),
  complete('grammar', 'gram-c1-inversion', 'C1', 'work', 'Under no circumstances ___ the door unlocked overnight.', ['should you leave', 'you should leave', 'you leave', 'should leave you'], 'Після заперечного виразу на початку речення потрібна інверсія.'),
  complete('grammar', 'gram-c1-subj', 'C1', 'community', 'Residents demanded that the plan ___ before any trees were cut down.', ['be withdrawn', 'is withdrawn', 'would withdraw', 'has withdrawn'], 'Після «demand that» вживають основну форму дієслова: «be withdrawn».'),
  complete('grammar', 'gram-c2-but', 'C2', 'culture', '___ for the intervention of one stubborn clerk, the manuscript would have been burnt.', ['But', 'Only', 'Except', 'Despite'], '«But for» означає «якби не».'),
  complete('grammar', 'gram-c2-lest', 'C2', 'work', 'He spoke in general terms lest anyone ___ the source of the information.', ['guess', 'guesses', 'would guess', 'guessed'], 'Після «lest» у формальному стилі стоїть основна форма дієслова.'),

  correct('corr-a1-like', 'A1', 'food', 'She like coffee in the morning.', ['She likes coffee in the morning.'], 'З «she» дієслово в Present Simple отримує «-s».'),
  correct('corr-a1-have', 'A1', 'home', 'They has a big garden.', ['They have a big garden.'], 'З «they» вживаємо «have».'),
  correct('corr-a2-go', 'A2', 'travel', 'Last summer we go to the sea.', ['Last summer we went to the sea.'], '«Last summer» указує на минуле: go — went.'),
  correct('corr-a2-much', 'A2', 'study', 'There are too much students in the room.', ['There are too many students in the room.'], '«Students» можна порахувати, тому потрібно «many».'),
  correct('corr-b1-enjoy', 'B1', 'leisure', 'I really enjoy to cook for my friends.', ['I really enjoy cooking for my friends.'], 'Після «enjoy» вживають герундій.'),
  correct('corr-b1-ask', 'B1', 'travel', 'He asked me where did I live.', ['He asked me where I lived.', 'He asked me where I live.'], 'У непрямому питанні прямий порядок слів і немає «did».'),
  correct('corr-b2-suggest', 'B2', 'work', 'My manager suggested me to take a short break.', ['My manager suggested that I take a short break.', 'My manager suggested I take a short break.', 'My manager suggested taking a short break.', 'My manager suggested that I should take a short break.', 'My manager suggested I should take a short break.'], '«Suggest» не вживають із «somebody to do»: suggest that… або suggest doing.'),
  correct('corr-c1-neither', 'C1', 'work', 'Neither the manager nor her assistants was informed about the change.', ['Neither the manager nor her assistants were informed about the change.'], 'У «neither… nor» дієслово узгоджується з ближчим підметом: assistants were.'),
  correct('corr-c1-hightime', 'C1', 'community', 'It is high time the council admits its mistake.', ['It is high time the council admitted its mistake.', 'It is high time that the council admitted its mistake.', 'It is high time for the council to admit its mistake.'], 'Після «it is high time» із підметом вживають Past Simple.'),

  correct('corr-c2-sooner', 'C2', 'home', 'No sooner had he sat down when the phone rang.', ['No sooner had he sat down than the phone rang.'], 'Після «no sooner» друга частина починається з «than».'),

  order('order-a1-dog', 'A1', 'home', 'my brother has a black dog', 'Порядок: підмет, дієслово, додаток. Прикметник стоїть перед іменником.'),
  order('order-a2-often', 'A2', 'food', 'we do not often eat in restaurants', 'Прислівник частоти стоїть між «do not» і дієсловом.', 'often we do not eat in restaurants'),
  order('order-b1-know', 'B1', 'travel', 'do you know what time the museum closes', 'У непрямому питанні після «what time» зберігається прямий порядок слів.'),
  order('order-b2-wish', 'B2', 'study', 'i wish i had started learning english much earlier', 'Жаль про минуле: wish + Past Perfect.'),
  order('order-c1-hardly', 'C1', 'travel', 'hardly had we left the station when the train broke down', '«Hardly» на початку речення потребує інверсії: had we left.'),
  order('order-c2-were', 'C2', 'work', 'were it not for her persistence the project would have collapsed', 'Умова без «if»: Were it not for… означає «якби не».', 'the project would have collapsed were it not for her persistence'),

  words('words-a1', 'A1', ['window', 'happy', 'bread', 'under', 'sister'], ['blem', 'shorp', 'tabbit', 'greal']),
  words('words-a2', 'A2', ['weather', 'borrow', 'kitchen', 'careful', 'invite'], ['drinnel', 'gomble', 'plarent', 'tamisk']),
  words('words-b1', 'B1', ['reliable', 'schedule', 'disappoint', 'crowded', 'purpose'], ['sharven', 'morpent', 'clisture', 'fendable']),
  words('words-b2', 'B2', ['reluctant', 'thorough', 'withdraw', 'outcome', 'plausible'], ['brintual', 'desparent', 'unfortable', 'concluse']),
  words('words-c1', 'C1', ['scrutiny', 'mitigate', 'tenuous', 'unprecedented', 'hinder'], ['obfurate', 'presticule', 'gravidous', 'incredience']),
  words('words-c2', 'C2', ['perfunctory', 'obviate', 'quixotic', 'truculent', 'assuage'], ['verisimulous', 'pernacity', 'ablusive', 'cantigious']),

  gaps('gaps-a1-day', 'A1', 'home', 'I get up at sev{en} o’clock. I drink a cup of te{a} and eat bre{ad} with cheese. Then I go to wo{rk} by bus.', 'Спирайтеся на сусідні слова: час, їжа, місце.'),
  gaps('gaps-a2-trip', 'A2', 'travel', 'Our hotel was near the bea{ch}, so we went swim{ming} every morning. The people were very frie{ndly} and the food was not expen{sive}.', 'Визначте частину мови: після «very» потрібен прикметник.'),
  gaps('gaps-b1-job', 'B1', 'work', 'Before you apply for a job, find out as much as pos{sible} about the company. Make a list of ques{tions} to ask, and prac{tise} your answers with somebody you tru{st}.', 'Зверніть увагу на сталі вирази: as much as possible.'),
  gaps('gaps-b2-city', 'B2', 'community', 'As rents continue to rise, many residents can no longer aff{ord} to live in the centre. Local businesses have become incre{asingly} worried about losing staff, and the council is under pres{sure} to find an effec{tive} solution.', 'Сполучення слів: afford to live, under pressure, effective solution.'),
  gaps('gaps-c1-debate', 'C1', 'science', 'The committee ackno{wledged} that the evidence was far from conc{lusive}. It nevertheless recommended a cau{tious} approach, on the assum{ption} that delaying would prove more costly.', 'Сполучення: far from conclusive, on the assumption that.'),
  gaps('gaps-c2-prose', 'C2', 'culture', 'Her prose is spare to the point of aust{erity}, yet it is never devo{id} of warmth. Critics who dismissed the early stories as sli{ght} have since had cause to rec{ant}.', 'Сполучення: to the point of, devoid of, had cause to.'),

  complete('vocabulary', 'vocab-a1-hungry', 'A1', 'food', 'I am ___. Can we have dinner now?', ['hungry', 'thirsty', 'tired', 'angry'], 'Підказка «dinner»: хочеться їсти.'),
  complete('vocabulary', 'vocab-a1-wear', 'A1', 'home', 'It is cold today. Please ___ a coat.', ['wear', 'cook', 'eat', 'read'], 'Одяг на собі: «wear».'),
  complete('vocabulary', 'vocab-a2-borrow', 'A2', 'study', 'Can I ___ your pen for a minute? I will give it back.', ['borrow', 'lend', 'return', 'spend'], '«Borrow» — взяти на час, «lend» — дати на час.'),
  complete('vocabulary', 'vocab-a2-miss', 'A2', 'transport', 'Hurry up, or we will ___ the last bus.', ['miss', 'lose', 'fail', 'drop'], 'Запізнитися на транспорт: «miss the bus».'),
  complete('vocabulary', 'vocab-b1-flexible', 'B1', 'transport', 'The ticket is ___: if your train is full, you can take an earlier one.', ['flexible', 'available', 'comfortable', 'regular'], 'Можливість змінити план описує слово «flexible».'),
  complete('vocabulary', 'vocab-b1-charge', 'B1', 'consumer', 'The hotel does not ___ extra for breakfast.', ['charge', 'pay', 'cost', 'owe'], 'Заклад «charges» — бере плату з клієнта.'),
  complete('vocabulary', 'vocab-b2-raise', 'B2', 'work', 'Several employees ___ concerns about the new rota.', ['raised', 'rose', 'lifted', 'grew'], 'Стале сполучення: raise concerns.'),
  complete('vocabulary', 'vocab-b2-turnout', 'B2', 'community', 'The ___ at the meeting was low: only twelve people came.', ['turnout', 'outcome', 'income', 'turnover'], '«Turnout» — кількість людей, що прийшли.'),
  complete('vocabulary', 'vocab-c1-shed', 'C1', 'science', 'The new study ___ light on how migrating birds find their way.', ['sheds', 'puts', 'gives', 'opens'], 'Ідіома: shed light on — прояснити.'),
  complete('vocabulary', 'vocab-c1-foregone', 'C1', 'community', 'With no other candidates, the result was a ___ conclusion.', ['foregone', 'forgotten', 'forthcoming', 'forbidden'], '«A foregone conclusion» — наперед відомий результат.'),
  complete('vocabulary', 'vocab-c2-short', 'C2', 'work', 'The proposal was given ___ shrift by the board and never discussed again.', ['short', 'thin', 'light', 'low'], '«Give short shrift» — швидко відкинути без уваги.'),
  complete('vocabulary', 'vocab-c2-beg', 'C2', 'culture', 'Her early retirement ___ belief: she had never seemed busier or happier.', ['beggared', 'defeated', 'exhausted', 'troubled'], '«Beggar belief» — бути неймовірним.'),
]
