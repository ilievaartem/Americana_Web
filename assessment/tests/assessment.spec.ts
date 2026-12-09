import { expect, test } from '@playwright/test'
import type { Attempt } from '../shared/assessment'

const route = '/english-assessment/'
const api = route + 'api/attempts/'
const correctOptions = [1, 1, 2, 3, 2, 1, 0, 3, 2, 0]

test('completes an adaptive test, gets a result, then starts over', async ({ page }, testInfo) => {
  if (process.env.ASSESSMENT_CHECK_AI) test.setTimeout(95_000)
  const response = await page.goto(route)
  expect(response?.headers()['x-robots-tag']).toBe('noindex, nofollow')
  await expect(page.getByRole('heading', { name: 'Знайдіть свій рівень англійської.' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => innerWidth),
  )
  if (process.env.ASSESSMENT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath('intro.png'), scale: 'css' })
  await page.getByRole('button', { name: 'Почати тест' }).click()
  for (const [index, option] of correctOptions.entries()) {
    await expect(page.getByText('Завдання ' + (index + 1) + ' з 11', { exact: true })).toBeVisible()
    if (index === 1) {
      await page.getByRole('button', { name: 'Показати текст замість аудіо' }).click()
      await expect(page.getByText('Our tour starts at ten.', { exact: false })).toBeVisible()
      await page.getByRole('button', { name: 'Приховати текст' }).click()
    }
    if (index === 4) await expect(page.getByRole('heading', { name: /ran ___ coffee/ })).toBeVisible()
    await page.getByRole('radio').nth(option).check()
    if (index === 4 && process.env.ASSESSMENT_SCREENSHOTS) {
      await page.screenshot({ path: testInfo.outputPath('question.png'), scale: 'css' })
    }
    await page.getByRole('button', { name: 'Далі', exact: true }).click()
  }
  await page.getByLabel('Відповідь англійською').fill(
    'Online classes are convenient because you can study at home. In a classroom, it is easier to practise with other students. For example, we could work together in pairs. I would recommend classroom lessons if you want to make friends and speak more often.',
  )
  await page.getByRole('button', { name: 'Отримати результат', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Ваш орієнтовний рівень' })).toBeVisible({ timeout: 77_000 })
  expect(await page.locator('.level').innerText()).toMatch(/^[ABC][12]$/)
  if (process.env.ASSESSMENT_CHECK_AI) await expect(page.getByText('Закриті завдання та оцінка письма ШІ')).toBeVisible()
  await expect(page.locator('.score-list')).toContainText('4 / 4')
  if (process.env.ASSESSMENT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath('result.png'), scale: 'css' })
  await page.getByRole('button', { name: 'Пройти ще раз' }).click()
  await expect(page.getByRole('button', { name: 'Почати тест' })).toBeVisible()
})

test('handles camera denial without blocking the test', async ({ page }) => {
  await page.addInitScript(() => {
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError') }
    }
  })
  await page.goto(route)
  await page.getByRole('checkbox', { name: /Увімкнути підказки з камери/ }).check()
  await page.getByRole('button', { name: 'Почати тест' }).click()
  await expect(page.getByRole('status')).toContainText('Тест можна продовжити')
  await page.getByRole('button', { name: 'Вимкнути' }).click()
  await expect(page.locator('video')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /My sister/ })).toBeVisible()
})

test('loads the camera model and warns when the video has no face', async ({ page }) => {
  test.skip(!process.env.ASSESSMENT_CHECK_CAMERA, 'Requires the public MediaPipe model and WASM assets')
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const ctx = canvas.getContext('2d')!
      const stream = canvas.captureStream(10)
      const timer = window.setInterval(() => {
        if (!stream.active) {
          window.clearInterval(timer)
          return
        }
        ctx.fillStyle = '#363636'
        ctx.fillRect(0, 0, 640, 480)
      }, 100)
      return stream
    }
  })
  await page.goto(route)
  await page.getByRole('checkbox', { name: /Увімкнути підказки з камери/ }).check()
  await page.getByRole('button', { name: 'Почати тест' }).click()
  await expect(page.getByRole('status')).toContainText('Розмістіть обличчя в межах кадру.', { timeout: 33_000 })
  await page.getByRole('button', { name: 'Завершити спробу' }).click()
  await expect(page.locator('video')).toHaveCount(0)
})

test('keeps answer keys server-side and retries an answer without advancing twice', async ({ request }) => {
  const response = await request.post(api)
  expect(response.ok()).toBe(true)
  let attempt = await response.json() as Attempt
  expect(attempt.task).not.toHaveProperty('answer')
  const endpoint = api + attempt.id + '/answer/'
  const invalid = await request.post(endpoint, { data: { taskId: attempt.task!.id, value: 17 } })
  expect(invalid.status()).toBe(400)
  for (let index = 0; index < 4; index += 1) {
    const data = { taskId: attempt.task!.id, value: 0 }
    const next = await request.post(endpoint, { data })
    expect(next.ok()).toBe(true)
    attempt = await next.json()
    const retry = await request.post(endpoint, { data })
    expect(await retry.json()).toEqual(attempt)
  }
  expect(attempt.task?.id).toBe('f1')
})
