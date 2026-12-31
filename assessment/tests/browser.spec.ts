import { expect, test } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import type { Attempt } from '../shared/assessment'
import { answerOnScreen, api, invite, mailTo, mockMedia, route, signIn, teacherKey } from './support/helpers'

const shots = process.env.ASSESSMENT_SCREENSHOTS
const portrait = 'tests/fixtures/portrait.jpg'
const face = () => 'data:image/jpeg;base64,' + readFileSync(portrait).toString('base64')

test('a student completes the test, both emails arrive and the teacher reviews the result', async ({ page, request, browserName }, info) => {
  const problems: string[] = []
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()) })
  page.on('pageerror', error => problems.push(error.message))
  const shot = async (name: string) => { if (shots) await page.screenshot({ path: `${shots}/${info.project.name}-${name}.png`, fullPage: true }) }
  const email = `${info.project.name}-${Date.now()}@example.test`
  await signIn(request)
  expect((await request.post(api + 'teacher/invitations/', { data: { email, send: true, settings: { verifyEmail: true, camera: false } } })).status()).toBe(201)
  const [invitation] = await mailTo(request, email)
  await mockMedia(page)
  await page.goto(invitation.text.match(/http:\S+#invite=[\w-]{32}/)![0])
  await expect(page.getByRole('button', { name: 'Перейти до підготовки' })).toBeVisible()
  expect(page.url()).not.toContain('invite=')
  await shot('1-welcome')
  await page.getByRole('button', { name: 'Перейти до підготовки' }).click()
  await page.getByRole('button', { name: 'Надіслати код' }).click()
  await expect(page.getByLabel('Код із листа')).toBeVisible()
  const code = (await mailTo(request, email, 2))[1].text.match(/\b\d{6}\b/)![0]
  await page.getByLabel('Код із листа').fill(code)
  await page.getByRole('button', { name: 'Підтвердити' }).click()

  await page.getByLabel('Ваше ім’я').fill('Марія Тест')
  const start = page.getByRole('button', { name: 'Почати тест' })
  await expect(page.getByRole('button', { name: 'Увімкнути мікрофон' })).toBeDisabled()
  await page.getByRole('checkbox', { name: /Погоджуюся/ }).check()
  await page.getByRole('button', { name: 'Увімкнути мікрофон' }).click()
  await expect(start).toBeEnabled()
  await shot('2-setup')
  const started = page.waitForResponse(response => response.url().endsWith('/api/attempts/') && response.request().method() === 'POST')
  await start.click()
  let attempt = await (await started).json() as Attempt
  const seen = new Set<string>()
  while (attempt.task) {
    const { task } = attempt
    if (!seen.has(task.format)) await shot('3-' + task.format)
    if (!seen.has(task.format) && task.audioSrc && browserName === 'chromium') {
      await page.getByRole('button', { name: 'Прослухати' }).click()
      await expect(page.getByText('Залишилося прослуховувань: 2')).toBeVisible()
    }
    seen.add(task.format)
    await answerOnScreen(page, task)
    if (seen.size === 1) {
      expect(await page.evaluate(() => document.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })))).toBe(false)
      await expect(page.getByText('Копіювання та вставлення під час тесту вимкнені.')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    const answered = page.waitForResponse(response => response.url().endsWith('/answer/'))
    await page.getByTestId('submit-answer').click()
    const response = await answered
    expect(response.status(), await response.text()).toBe(200)
    attempt = await response.json()
  }
  expect(seen.size).toBeGreaterThan(9)
  await expect(page.getByTestId('overall-level')).toHaveText(/^[ABC][12]$/, { timeout: 30_000 })
  await expect(page.getByTestId('skill-speaking')).toContainText('B1')
  await shot('4-report')

  const messages = await mailTo(request, email, 3)
  const link = messages[2].text.match(/http:\S+\/report\/#t=[\w-]{32}/)![0]
  const teacher = (await mailTo(request, 'teacher@example.test')).filter(message => message.text.includes(email)).at(-1)!
  expect(teacher.text).toContain('Спроба копіювання або вставлення')
  expect(teacher.raw).not.toMatch(/image\/jpeg|Content-Disposition: attachment/i)

  await page.goto(teacher.text.match(/http:\S+\/review\/#attempt=[\w-]{36}/)![0])
  await page.getByLabel('Ключ викладача').fill(teacherKey)
  await page.getByRole('button', { name: 'Увійти' }).click()
  const detail = page.getByTestId('review-detail')
  await expect(detail.getByRole('heading', { name: 'Марія Тест' })).toBeVisible()
  await expect(detail.getByText('Спроба копіювання або вставлення')).toBeVisible()
  await detail.getByRole('button', { name: 'Хибне' }).first().click()
  await expect(detail.getByRole('button', { name: 'Хибне' }).first()).toHaveAttribute('aria-pressed', 'true')
  await detail.getByText(/Усі відповіді/).click()
  await expect(detail.getByLabel('Голосова відповідь')).toHaveCount(3)
  await shot('5-teacher-detail')
  await page.getByRole('button', { name: 'Запрошення' }).click()
  await shot('6-invitations')

  await page.goto(link)
  await expect(page.getByRole('heading', { name: /Марія Тест/ })).toBeVisible()
  expect(page.url()).not.toContain('t=')
  page.on('dialog', dialog => void dialog.accept())
  await page.getByRole('button', { name: 'Видалити мої дані' }).click()
  await expect(page.getByText('Усі дані цього тесту видалено.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Звіт недоступний')).toBeVisible()
  // Firefox logs work that the test itself stops by leaving a page. 401 is the expected answer before the teacher signs in and after the deletion.
  expect(problems.filter(text => !/401|fullscreen|Navigated away from page/i.test(text))).toEqual([])
})

test('the test survives a reload and leaving the tab is recorded, not punished', async ({ page, request }) => {
  await mockMedia(page)
  const { link, id } = await invite(request, { settings: { camera: false } })
  await page.goto(link)
  const enter = async (button: string) => {
    await page.getByRole('checkbox', { name: /Погоджуюся/ }).check()
    await page.getByRole('button', { name: 'Увімкнути мікрофон' }).click()
    await page.getByRole('button', { name: button, exact: true }).click()
  }
  await page.getByRole('button', { name: 'Перейти до підготовки' }).click()
  await enter('Почати тест')
  await page.getByRole('button', { name: 'Пропустити завдання' }).click()
  await expect(page.getByText('Завдання 2, усього')).toBeVisible()
  const task = await page.locator('form.question').getAttribute('data-task')
  await page.evaluate(async () => {
    const hide = (value: boolean) => { Object.defineProperty(document, 'hidden', { configurable: true, value }); document.dispatchEvent(new Event('visibilitychange')) }
    hide(true)
    await new Promise(resolve => setTimeout(resolve, 1300))
    hide(false)
  })
  await expect(page.getByText('Ви виходили з вкладки тесту.')).toBeVisible()
  await expect(page.locator('form.question')).toHaveAttribute('data-task', task!)

  await page.reload()
  await page.getByRole('button', { name: 'Продовжити тест' }).click()
  await enter('Продовжити тест')
  await expect(page.locator('form.question')).toHaveAttribute('data-task', task!)
  const overview = await (await request.get(api + 'teacher/overview/')).json()
  const attemptId = overview.invitations.find((item: { id: string }) => item.id === id).attemptId
  const { events } = await (await request.get(`${api}teacher/attempts/${attemptId}/`)).json()
  expect(events.map((event: { kind: string }) => event.kind)).toEqual(expect.arrayContaining(['tab-hidden', 'resumed']))
  expect(events.find((event: { kind: string }) => event.kind === 'tab-hidden').durationMs).toBeGreaterThan(1200)

  // The connection fails once: the answer stays on screen and can be sent again.
  await page.route('**/answer/', handler => handler.abort(), { times: 1 })
  await page.getByRole('button', { name: 'Пропустити завдання' }).click()
  await expect(page.getByText(/Немає з’єднання/)).toBeVisible()
  await page.getByRole('button', { name: 'Пропустити завдання' }).click()
  await expect(page.getByText('Завдання 3, усього')).toBeVisible()

  await request.post(`${api}teacher/invitations/${id}/revoke/`, { data: {} })
  await page.goto(link)
  await expect(page.getByTestId('invitation-closed')).toContainText('скасував')
})

test('denied permission is explained and the test does not start', async ({ page, request }) => {
  await mockMedia(page)
  await page.addInitScript(() => { Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => { throw new DOMException('Denied', 'NotAllowedError') } } }) })
  await page.goto((await invite(request)).link)
  await page.getByRole('button', { name: 'Перейти до підготовки' }).click()
  await page.getByRole('checkbox', { name: /Погоджуюся/ }).check()
  await page.getByRole('button', { name: 'Увімкнути камеру й мікрофон' }).click()
  await expect(page.getByText(/Доступ до камери або мікрофона відхилено/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Почати тест' })).toBeDisabled()
})

test('the teacher creates invitations and approves a generated question', async ({ page }) => {
  await page.goto(route + 'review/')
  await page.getByLabel('Ключ викладача').fill('wrong key')
  await page.getByRole('button', { name: 'Увійти' }).click()
  await expect(page.getByText('Неправильний ключ викладача.')).toBeVisible()
  await page.getByLabel('Ключ викладача').fill(teacherKey)
  await page.getByRole('button', { name: 'Увійти' }).click()
  await page.getByRole('button', { name: 'Запрошення' }).click()
  await page.getByLabel(/Ім’я учня/).fill('Новий учень')
  await page.getByRole('button', { name: 'Створити запрошення' }).click()
  await expect(page.getByTestId('invitation-link')).toContainText('#invite=')
  await expect(page.getByRole('row', { name: /Новий учень/ }).first()).toContainText('Очікує')
  await page.getByRole('button', { name: 'Нові питання' }).click()
  await page.getByLabel('Тема').fill('libraries ' + Date.now())
  await page.getByRole('button', { name: 'Створити чернетку' }).click()
  const draft = page.locator('article').first()
  await expect(draft).toContainText('The library ___ at nine')
  const approve = draft.getByRole('button', { name: 'Додати до тесту' })
  // The second identical draft is refused as a duplicate, so only the first project can approve.
  if (await approve.isVisible()) {
    await approve.click()
    await expect(page.getByText('у тесті').first()).toBeVisible()
  } else await expect(draft.getByText(/Не пройдено перевірок/)).toBeVisible()
})

test('real face detection records absence and a second person with snapshots', async ({ page, request }, info) => {
  test.skip(!existsSync(portrait), 'Run "node tests/support/fixtures.mjs" to download the portrait')
  test.skip(info.project.name === 'webkit', 'Playwright WebKit has no camera support on every platform')
  await page.goto(route)
  // MediaPipe needs WebGL. Headless Firefox on Linux has none, and there the application only reports that the camera check failed.
  test.skip(info.project.name === 'firefox' && !await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2'))), 'No WebGL in this browser')
  await mockMedia(page, face())
  const { link, id } = await invite(request)
  const external: string[] = []
  page.on('request', sent => { if (!/^(http:\/\/localhost:3110|data:|blob:)/.test(sent.url())) external.push(sent.url()) })
  await page.goto(link)
  await page.getByRole('button', { name: 'Перейти до підготовки' }).click()
  await page.getByRole('checkbox', { name: /Погоджуюся/ }).check()
  await page.getByRole('button', { name: 'Увімкнути камеру й мікрофон' }).click()
  await expect(page.getByTestId('camera-status')).toHaveAttribute('data-status', 'center', { timeout: 60_000 })
  if (shots) await page.screenshot({ path: `${shots}/${info.project.name}-7-camera.png`, fullPage: true })
  await page.getByRole('button', { name: 'Почати тест' }).click()
  await expect(page.locator('form.question')).toBeVisible()
  const mode = (value: string) => page.evaluate(next => { (window as unknown as { cameraMode: string }).cameraMode = next }, value)
  await mode('empty')
  await page.waitForTimeout(6000)
  await mode('two')
  await page.waitForTimeout(6000)
  await mode('face')
  await page.waitForTimeout(3000)
  await expect(page.locator('form.question')).toBeVisible()
  const overview = await (await request.get(api + 'teacher/overview/')).json()
  const attemptId = overview.invitations.find((item: { id: string }) => item.id === id).attemptId
  const { events } = await (await request.get(`${api}teacher/attempts/${attemptId}/`)).json()
  const kinds = events.map((event: { kind: string }) => event.kind)
  expect(kinds).toEqual(expect.arrayContaining(['face-missing', 'multiple-faces']))
  const flagged = events.find((event: { kind: string }) => event.kind === 'face-missing')
  expect(flagged).toMatchObject({ hasPhoto: true, decision: 'unreviewed' })
  const photo = await request.get(`${api}teacher/events/${flagged.id}/photo/`)
  expect(photo.headers()['content-type']).toBe('image/jpeg')
  expect(external).toEqual([])
})
