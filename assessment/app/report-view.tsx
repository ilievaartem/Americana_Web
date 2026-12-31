import { skills, type Report } from '../shared/assessment'
import { confidenceNames, criterionNames, formatNames, notCertificate, skillNames } from '../shared/labels'

const range = (low: string | null, high: string | null) => !low || !high ? '—' : low === high ? low : `${low}–${high}`

function Lines({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null
  return <section><h2>{title}</h2><ul className="plain-list">{items.map(item => <li key={item}>{item}</li>)}</ul></section>
}

export function ReportView({ report }: { report: Report }) {
  const { level, score, open, mistakes } = report
  return <div className="report-body" data-testid="report">
    <div className="result-lead">
      <strong className="level" data-testid="overall-level">{level ?? '—'}</strong>
      <div>
        <p className="result-score">{score === null ? 'Рівень не визначено' : `${score} зі 100`}</p>
        <p>Імовірний діапазон {range(report.low, report.high)}. Впевненість {confidenceNames[report.confidence]}.{report.basis === 'partial' && ' Результат частковий.'}</p>
      </div>
    </div>
    <dl className="score-list">{skills.map(skill => {
      const entry = report.skills[skill]
      return <div key={skill} data-testid={'skill-' + skill}>
        <dt>{skillNames[skill]}</dt>
        <dd><strong>{entry.level ?? 'Без оцінки'}</strong>{entry.score !== null && <span>{entry.score} зі 100 · діапазон {range(entry.low, entry.high)} · впевненість {confidenceNames[entry.confidence]}</span>}</dd>
        {entry.score !== null && <dd className="score-bar" aria-hidden="true"><span style={{ width: Math.max(2, entry.score) + '%' }} /></dd>}
        <dd className="skill-feedback">{entry.feedback}</dd>
      </div>
    })}</dl>
    <section className="feedback"><h2>Чому такий рівень</h2>{report.explanation.map(line => <p key={line}>{line}</p>)}</section>
    <Lines title="Сильні сторони" items={report.strengths} />
    <Lines title="Над чим попрацювати" items={report.weaknesses} />
    {report.nextLevel && <Lines title={'Як дійти до ' + report.nextLevel.level} items={report.nextLevel.steps} />}
    <Lines title="Поради для практики" items={report.recommendations} />
    {open.length > 0 && <section><h2>Письмо й говоріння</h2>
      {open.map(grade => <details key={grade.taskId} className="entry">
        <summary><span lang="en">{grade.prompt}</span> <strong>{grade.level ?? 'Без оцінки'}</strong></summary>
        {Object.keys(grade.criteria).length > 0 && <dl className="criteria">{Object.entries(grade.criteria).map(([name, value]) => <div key={name}>
          <dt>{criterionNames[name as keyof typeof criterionNames]}</dt><dd>{value}</dd></div>)}</dl>}
        <p>{grade.feedback || (grade.level ? '' : 'Відповідь закоротка або її не вдалося оцінити автоматично.')}</p>
        {grade.transcript && <p className="fine">Розпізнане мовлення: <span lang="en">{grade.transcript}</span></p>}
        {grade.corrections.length > 0 && <ul className="corrections">{grade.corrections.map((item, index) => <li key={index}>
          <del lang="en">{item.quote}</del> <ins lang="en">{item.correction}</ins><p className="fine">{item.explanation}</p></li>)}</ul>}
      </details>)}
    </section>}
    {mistakes.length > 0 && <section><h2>Розбір помилок</h2>
      {mistakes.map(mistake => <details key={mistake.taskId} className="entry">
        <summary>{skillNames[mistake.skill]} · {formatNames[mistake.format]}</summary>
        <p lang="en">{mistake.prompt}</p>
        <dl className="answer-pair">
          <div><dt>Ваша відповідь</dt><dd lang="en">{mistake.given || '—'}</dd></div>
          <div><dt>Правильно</dt><dd lang="en">{mistake.correct}</dd></div>
        </dl>
        <p>{mistake.explanation}</p>
      </details>)}
    </section>}
    <p className="fine">{notCertificate} Письмо й говоріння оцінює програма. Вимову вона не оцінює. Викладач може змінити висновок.</p>
  </div>
}
