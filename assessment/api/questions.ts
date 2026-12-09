import type { Level, Skill, Task } from '../shared/assessment'

export type Question = Task & { answer: number; level: Level }

function question(
  id: string, level: Level, skill: Skill, prompt: string, options: string[], answer: number,
  material?: Pick<Task, 'passage' | 'audio'>,
): Question {
  return { id, level, skill, prompt, options, answer, ...material }
}

export const opening = [
  question('a1-language', 'A1', 'language', 'Complete the sentence: My sister ___ a nurse.', ['am', 'is', 'are', 'be'], 1),
  question('a2-listening', 'A2', 'listening', 'When should the visitor arrive?', ['At 9:15', 'At 9:30', 'At 10:00', 'At 10:30'], 1,
    { audio: 'Our tour starts at ten. Please be at the front desk half an hour before it begins.' }),
  question('b1-reading', 'B1', 'reading', 'Why did Nadia change her plan?', ['She found a cheaper ticket.', 'The meeting moved online.', 'Her original train was unavailable.', 'She wanted to visit a friend.'], 2,
    { passage: 'Nadia had planned to take the evening train to Lviv. When she arrived at the station, the clerk told her that the evening service had been cancelled, so she booked a seat for the following morning.' }),
  question('b2-language', 'B2', 'language', 'Complete the sentence: If you ___ me earlier, I could have helped.', ['tell', 'would tell', 'have told', 'had told'], 3),
]

export const foundation = [
  question('f1', 'A1', 'reading', 'Where is the café?', ['Near the station', 'Inside a library', 'Across from a park', 'Behind a hotel'], 2,
    { passage: 'Meet us at the Blue Door Café. It is across from the park, next to the bookstore.' }),
  question('f2', 'A1', 'listening', 'What does the speaker need?', ['A new ticket', 'A glass of water', 'A larger bag', 'A blue jacket'], 3,
    { audio: 'I need my blue jacket. It is cold outside today.' }),
  question('f3', 'A2', 'language', 'Complete the sentence: We ___ to the cinema last night.', ['went', 'go', 'gone', 'going'], 0),
  question('f4', 'A2', 'reading', 'What should visitors do when they arrive?', ['Pay in cash', 'Call the office', 'Show an email', 'Fill in a form'], 2,
    { passage: 'Your booking is confirmed. There is no need to print a ticket. Please show this email at the entrance. The doors open at six.' }),
  question('f5', 'B1', 'language', 'Which sentence describes an action that started in the past and continues now?', ['I lived here in 2019.', 'I will live here next year.', 'I had lived here before moving away.', 'I have lived here since 2019.'], 3),
  question('f6', 'B1', 'listening', 'What will the speaker do next?', ['Buy bread', 'Go home immediately', 'Send the address', 'Ask for a refund'], 0,
    { audio: 'I have picked up the vegetables and some milk. Before I go home, I will stop at the bakery for bread.' }),
]

export const challenge = [
  question('h1', 'B1', 'language', 'Complete the sentence: We ran ___ coffee, so I went to the shop.', ['off from', 'away with', 'out of', 'into'], 2),
  question('h2', 'B2', 'listening', 'What is the speaker implying about the original plan?', ['It was finished ahead of time.', 'It required more money than expected.', 'The venue was too far away.', 'Nobody liked the original topic.'], 1,
    { audio: 'We could have held the event in the hall as planned, but the revised estimate left us without enough money to invite any guests. That is why we chose the library instead.' }),
  question('h3', 'B2', 'reading', 'How did the pilot project affect the final decision?', ['It showed a benefit that supported expansion.', 'It showed that all residents opposed the project.', 'It prevented the council from gathering evidence.', 'It showed that the expense doubled.'], 0,
    { passage: 'The council initially funded only a two-month trial. By the end, library visits had risen on days with evening opening hours, while the extra cost was lower than predicted. The council approved evening hours at three more branches.' }),
  question('h4', 'C1', 'language', 'Choose the best completion: Not until the data had been checked ___ the findings.', ['we published', 'had we publishing', 'publishing we', 'did we publish'], 3),
  question('h5', 'C1', 'reading', 'Which statement captures the writer’s position?', ['The survey proves that the policy failed.', 'Survey responses should be discarded entirely.', 'The results are useful but cannot support a broad conclusion.', 'The sample size makes the results conclusive.'], 2,
    { passage: 'The survey provides a revealing account of frequent users’ concerns. Still, the recruitment process favoured those who already use the platform regularly. Presenting their responses as the views of all residents would go beyond what the evidence can justify.' }),
  question('h6', 'C2', 'reading', 'What does the speaker mean by “make a virtue of necessity” in this context?', ['They framed a step they had little choice about as a deliberate strength.', 'They abandoned the proposal as soon as funding appeared.', 'They admitted that the budget was unrelated to the decision.', 'They chose a more expensive option to signal commitment.'], 0,
    { passage: 'With its budget halved, the museum could no longer mount the planned international exhibition. In calling the smaller programme a return to its community roots, the director appeared to make a virtue of necessity.' }),
]

export const writing: Task = {
  id: 'writing',
  skill: 'writing',
  prompt: 'A new student is deciding whether to learn English online or in a classroom. Write them a short message in English. Compare the two options, give a specific example, and explain which you would recommend and why. Aim for 80–150 words, or write as much as you can.',
}
