'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { generatedFormats, levels, type GeneratedItem } from '../../shared/assessment'
import { skillNames } from '../../shared/labels'
import { messageOf, request } from '../request'

const checkNames: Record<string, string> = {
  'four different options': 'Чотири різні варіанти', 'no option stands out by length': 'Жоден варіант не вирізняється довжиною', 'suitable content': 'Прийнятний зміст',
  'text length suits the level': 'Довжина тексту відповідає рівню', 'text has no blank': 'Текст без пропусків', 'exactly one blank': 'Рівно один пропуск', 'sentence length suits the level': 'Довжина речення відповідає рівню',
  'independent solver finds the key': 'Незалежна перевірка знаходить відповідь', 'no second defensible answer': 'Немає другої правильної відповіді', 'estimated level is close': 'Рівень оцінено близько',
  'needs the text to answer': 'Без тексту не відповісти', 'not a duplicate': 'Не повторює наявні питання',
}

export function QuestionBank() {
  const [items, setItems] = useState<GeneratedItem[]>([])
  const [form, setForm] = useState({ skill: 'reading', level: 'B1', topic: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(() => request<GeneratedItem[]>('teacher/items').then(setItems).catch(failure => setError(messageOf(failure))), [])
  useEffect(() => { void load() }, [load])

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try { await action(); await load() } catch (failure) { setError(messageOf(failure)) } finally { setBusy(false) }
  }
  function generate(event: FormEvent) {
    event.preventDefault()
    void run(() => request('teacher/items', { body: form }))
  }
  return <section className="review-section">
    <h1>Нові питання</h1>
    <p className="intro-description">Локальна модель пише чернетку, програма її перевіряє. До тесту питання потрапляє лише після вашого схвалення.</p>
    <form className="writing item-form" onSubmit={generate}>
      <label>Навичка<select value={form.skill} onChange={event => setForm({ ...form, skill: event.target.value })}>{generatedFormats.map(skill => <option key={skill} value={skill}>{skillNames[skill]}</option>)}</select></label>
      <label>Рівень<select value={form.level} onChange={event => setForm({ ...form, level: event.target.value })}>{levels.map(level => <option key={level}>{level}</option>)}</select></label>
      <label>Тема<input required maxLength={80} value={form.topic} placeholder="наприклад, public libraries" onChange={event => setForm({ ...form, topic: event.target.value })} /></label>
      <button className="primary" disabled={busy}>{busy ? 'Зачекайте…' : 'Створити чернетку'}</button>
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    {!items.length && <p>Чернеток ще немає.</p>}
    {items.map(item => {
      const failed = item.checks.filter(check => !check.passed)
      return <article key={item.id} className="draft" data-status={item.status}>
        <p className="section-label">{skillNames[item.skill]} · {item.level} · {item.topic}{item.status === 'approved' && ' · у тесті'}</p>
        <p className="passage" lang="en">{item.passage}</p><p lang="en"><strong>{item.prompt}</strong></p>
        <ol className="draft-options" lang="en">{item.options.map((option, index) => <li key={index} data-correct={index === 0}>{option}{index === 0 && <span lang="uk"> (правильно)</span>}</li>)}</ol>
        <p className="fine">{item.explanation}</p>
        <details><summary>{failed.length ? `Не пройдено перевірок: ${failed.length}` : 'Усі перевірки пройдено'}</summary>
          <ul className="plain-list">{item.checks.map(check => <li key={check.name}>{check.passed ? 'Так' : 'Ні'}: {checkNames[check.name] ?? check.name}{check.detail && ` (${check.detail})`}</li>)}</ul></details>
        <div className="actions">
          {item.status === 'draft' && !failed.length && <button className="primary" disabled={busy} onClick={() => void run(() => request('teacher/items/' + item.id, { body: { status: 'approved' } }))}>Додати до тесту</button>}
          <button className="secondary" disabled={busy} onClick={() => void run(() => request('teacher/items/' + item.id, { body: { status: 'rejected' } }))}>{item.status === 'approved' ? 'Вилучити з тесту' : 'Відхилити'}</button>
        </div>
      </article>
    })}
  </section>
}
