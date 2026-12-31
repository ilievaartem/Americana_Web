import type { Confidence, Criterion, EventKind, Format, Skill } from './assessment'

export const skillNames: Record<Skill, string> = {
  reading: 'Читання', listening: 'Аудіювання', writing: 'Письмо', speaking: 'Говоріння', grammar: 'Граматика', vocabulary: 'Лексика',
}
export const confidenceNames: Record<Confidence, string> = { high: 'висока', medium: 'середня', low: 'низька' }
export const criterionNames: Record<Criterion, string> = {
  task: 'Виконання завдання', coherence: 'Зв’язність', vocabulary: 'Лексика', grammar: 'Граматика', fluency: 'Темп мовлення',
}
export const formatNames: Record<Format, string> = {
  'real-word': 'Справжні слова', 'gap-fill': 'Пропущені літери', 'sentence-completion': 'Доповнення речення', reading: 'Коротке читання',
  'interactive-reading': 'Читання із завданнями', dictation: 'Диктант', listening: 'Розуміння уривка', 'interactive-listening': 'Розмова',
  correction: 'Виправлення помилки', reconstruction: 'Порядок слів', 'photo-writing': 'Опис фото', 'open-writing': 'Письмова відповідь',
  'photo-speaking': 'Усний опис фото', 'extended-speaking': 'Розгорнута відповідь', scenario: 'Ситуація',
}
export const eventNames: Record<EventKind, string> = {
  'looked-away': 'Тривалий погляд або поворот голови вбік', 'face-missing': 'Обличчя поза кадром', 'multiple-faces': 'Кілька людей у кадрі',
  phone: 'Предмет, схожий на телефон', 'camera-lost': 'Камеру перервано', 'tab-hidden': 'Перехід на іншу вкладку',
  'focus-lost': 'Вікно втратило фокус', 'fullscreen-exit': 'Вихід із повноекранного режиму', clipboard: 'Спроба копіювання або вставлення', resumed: 'Тест відновлено після перерви',
}
export const notCertificate = 'Це орієнтовна оцінка для вибору курсу, а не офіційний сертифікат CEFR.'
