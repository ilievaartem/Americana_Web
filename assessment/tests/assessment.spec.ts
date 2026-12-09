import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { classifyAttention } from '../app/attention'
import type { Answer, Attempt } from '../shared/assessment'

const route = '/english-assessment/'
const api = route + 'api/attempts/'
const expectedAnswers: Record<string, number | string> = {
  'read-o1': 1, 'read-o2': 2, 'read-o3': 3,
  'listen-o1': 0, 'listen-o2': 'Tracing rivers to their fountains makes the most charming of travels.', 'listen-o3': 1,
  'read-h1': 1, 'read-h2': 3, 'read-h3': 2,
  'listen-h1': 'He gave the discussion up with a slight shrug of the shoulders.',
  'listen-h2': 0, 'listen-h3': 'The suggestion he had laughed at was not so entirely foolish as he had been pleased to consider it.',
  'write-email': 'Hello, I registered for the evening course, but my manager has changed my shifts. I now work on Tuesday evenings. Could I move to a different group? I am available on Mondays or Thursdays after six. Thank you for your help. I look forward to hearing from you.',
  'write-opinion': 'I think turning some parking spaces into small parks would make our town more pleasant. For example, parents could sit near the library while children wait for their activities. More trees would provide shade during hot weather, and visitors could spend more time on the street. However, people who cannot walk far might find it harder to visit local shops. I would keep accessible parking near the busiest places and try the change on just one street to learn what works.',
}

async function submit(request: APIRequestContext, attempt: Attempt, value: Answer) {
  return request.post(api + attempt.id + '/answer/', {
    data: { taskId: attempt.task!.id, value, cameraReady: true },
    timeout: process.env.ASSESSMENT_CHECK_AI ? 240_000 : 25_000,
  })
}

test('distinguishes gaze directions and a normal blink', () => {
  const landmarks = Array.from({ length: 264 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }))
  landmarks[33].x = 0.4
  landmarks[263].x = 0.6
  const eyes = (names: string[]) => names.map(categoryName => ({ categoryName, displayName: categoryName, score: 0.8, index: 0 }))
  const sample = (names: string[], faces = [landmarks]) => ({
    faceLandmarks: faces,
    faceBlendshapes: [{ categories: eyes(names), headIndex: 0, headName: '' }],
    facialTransformationMatrixes: [],
  })

  expect(classifyAttention(sample([]))).toBe('center')
  expect(classifyAttention(sample(['eyeLookInLeft', 'eyeLookOutRight']))).toBe('away')
  expect(classifyAttention(sample(['eyeBlinkLeft']))).toBe('blink')
  expect(classifyAttention(sample([], []))).toBe('missing')
  expect(classifyAttention(sample([], [landmarks, landmarks]))).toBe('multiple')
})

function speakingFixture(taskId: string) {
  const override = taskId === 'speak-photo' ? process.env.ASSESSMENT_QA_PHOTO_WAV : process.env.ASSESSMENT_QA_OPINION_WAV
  return override || resolve('public/media/listen-o1.wav')
}

test('requires camera readiness and never exposes the answer key', async ({ request }) => {
  expect((await request.post(api, { data: { cameraReady: false } })).ok()).toBe(false)
  const started = await request.post(api, { data: { cameraReady: true } })
  expect(started.ok()).toBe(true)
  const attempt = await started.json() as Attempt
  expect(attempt.total).toBe(16)
  expect(attempt.task).toMatchObject({ kind: 'choice', skill: 'reading' })
  expect(attempt.task).not.toHaveProperty('key')
  expect(attempt.task).not.toHaveProperty('answer')
  const endpoint = api + attempt.id + '/answer/'
  const value = expectedAnswers[attempt.task!.id]
  expect((await request.post(endpoint, { data: { taskId: attempt.task!.id, value, cameraReady: false } })).ok()).toBe(false)
  expect((await submit(request, attempt, 17)).status()).toBe(400)
  const first = await submit(request, attempt, value)
  expect(first.ok()).toBe(true)
  const replay = await submit(request, attempt, value)
  expect(await replay.json()).toEqual(await first.json())
})

test('scores two written and two recorded answers alongside reading and listening', async ({ request }) => {
  if (process.env.ASSESSMENT_CHECK_AI) test.setTimeout(265_000)
  const started = await request.post(api, { data: { cameraReady: true } })
  expect(started.ok()).toBe(true)
  let attempt = await started.json() as Attempt
  const counts = { reading: 0, listening: 0, writing: 0, speaking: 0 }

  while (attempt.task) {
    const task = attempt.task
    counts[task.skill] += 1
    if (task.audioSrc) {
      expect(task).not.toHaveProperty('transcript')
      const clip = await request.get(route.slice(0, -1) + task.audioSrc)
      expect(clip.ok()).toBe(true)
      expect((await clip.body()).subarray(0, 4).toString()).toBe('RIFF')
    }
    if (task.imageSrc) {
      const photo = await request.get(route.slice(0, -1) + task.imageSrc)
      expect(photo.ok()).toBe(true)
      expect(photo.headers()['content-type']).toContain('image/webp')
    }
    const value = task.kind === 'speaking'
      ? { audioBase64: (await readFile(speakingFixture(task.id))).toString('base64'), mimeType: 'audio/wav' }
      : expectedAnswers[task.id]
    expect(value).toBeDefined()
    if (task.kind === 'speaking' && counts.speaking === 1) {
      expect((await submit(request, attempt, { audioBase64: 'ZHVtbXk=', mimeType: 'audio/x-invalid' })).status()).toBe(400)
    }
    const response = await submit(request, attempt, value)
    expect(response.ok(), await response.text()).toBe(true)
    attempt = await response.json() as Attempt
  }

  expect(counts).toEqual({ reading: 6, listening: 6, writing: 2, speaking: 2 })
  expect(attempt.result?.level).toMatch(/^[ABC][12]$/)
  expect(attempt.result?.skills.reading.score).toBe(100)
  expect(attempt.result?.skills.listening.score).toBe(100)
  if (process.env.ASSESSMENT_CHECK_AI) {
    expect(attempt.result?.basis).toBe('ai')
    expect(attempt.result?.skills.writing.level).toMatch(/^[ABC][12]$/)
    expect(attempt.result?.skills.speaking.level).toMatch(/^[ABC][12]$/)
  }
})

async function prepare(page: Page) {
  await page.getByRole('button', { name: 'Перевірити обладнання' }).click()
  await page.getByRole('checkbox', { name: /Погоджуюся/ }).check()
  await page.getByRole('button', { name: 'Увімкнути камеру й мікрофон' }).click()
}

test('camera permission is required and the entry page fits mobile and desktop', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError') }
  })
  const response = await page.goto(route)
  expect(response?.headers()['x-robots-tag']).toBe('noindex, nofollow')
  expect(response?.headers()['permissions-policy']).toContain('microphone=(self)')
  await expect(page.getByRole('heading', { name: /Дізнайтеся свій рівень англійської/ })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth))
  const credits = await page.request.get(route + 'credits/')
  expect(credits.ok()).toBe(true)
  expect(await credits.text()).toContain('Shixart1985')
  if (process.env.ASSESSMENT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath('intro.png'), scale: 'css', animations: 'disabled' })
  await prepare(page)
  await expect(page.getByRole('button', { name: 'Почати тест', exact: true })).toBeDisabled()
  await expect(page.getByText(/дозвіл|відхилено|дозвольте/i).first()).toBeVisible()
})

test('completes the browser flow with live face analysis and records speech', async ({ page }, testInfo) => {
  const portrait = process.env.ASSESSMENT_QA_PORTRAIT
  test.skip(!portrait, 'Requires the MediaPipe test portrait and network access to the model')
  test.setTimeout(115_000)
  await page.route('**/qa-face.jpg', response => response.fulfill({ path: portrait, contentType: 'image/jpeg' }))
  await page.addInitScript(() => {
    let blank = false
    document.addEventListener('qa:blank-camera', () => { blank = true })
    document.addEventListener('qa:restore-camera', () => { blank = false })
    navigator.mediaDevices.getUserMedia = async constraints => {
      const output = new MediaStream()
      if (constraints?.video) {
        const canvas = document.createElement('canvas')
        canvas.width = 640
        canvas.height = 480
        const image = new Image()
        image.src = '/qa-face.jpg'
        await image.decode()
        const ctx = canvas.getContext('2d')!
        const track = canvas.captureStream(12).getVideoTracks()[0]
        const draw = window.setInterval(() => {
          if (track.readyState === 'ended') return window.clearInterval(draw)
          ctx.fillStyle = '#aaa'
          ctx.fillRect(0, 0, 640, 480)
          if (!blank) {
            const width = Math.min(640, 480 * image.width / image.height)
            ctx.drawImage(image, (640 - width) / 2, 0, width, 480)
          }
        }, 80)
        output.addTrack(track)
      }
      if (constraints?.audio) {
        const context = new AudioContext()
        const audio = context.createMediaStreamDestination()
        const oscillator = context.createOscillator()
        oscillator.connect(audio)
        oscillator.start()
        void context.resume()
        const track = audio.stream.getAudioTracks()[0]
        const dispose = window.setInterval(() => {
          if (track.readyState !== 'ended') return
          window.clearInterval(dispose)
          void context.close()
        }, 100)
        output.addTrack(track)
      }
      return output
    }
  })
  await page.goto(route)
  await prepare(page)
  const start = page.getByRole('button', { name: 'Почати тест', exact: true })
  await expect(start).toBeEnabled({ timeout: 36_000 })
  if (process.env.ASSESSMENT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath('equipment.png'), scale: 'css', animations: 'disabled' })

  const taskResponse = page.waitForResponse(response => response.url().endsWith('/api/attempts/') && response.request().method() === 'POST')
  await start.click()
  let attempt = await (await taskResponse).json() as Attempt

  while (attempt.task) {
    const task = attempt.task
    const next = page.getByRole('button', { name: attempt.position === attempt.total ? 'Отримати результат' : 'Далі', exact: true })
    if (task.audioSrc) {
      const clip = page.locator('audio[aria-label="Аудіо завдання"]')
      await expect.poll(() => clip.evaluate(element => (element as HTMLAudioElement).duration)).toBeGreaterThan(0)
    }
    if (task.options) {
      await page.getByRole('radio').nth(Number(expectedAnswers[task.id])).check()
      if (attempt.position === 1) {
        await page.evaluate(() => document.dispatchEvent(new Event('qa:blank-camera')))
        await expect(next).toBeDisabled({ timeout: 7_000 })
        await page.evaluate(() => document.dispatchEvent(new Event('qa:restore-camera')))
      }
    } else if (task.kind === 'speaking') {
      await page.getByRole('button', { name: 'Почати запис' }).click()
      await page.waitForTimeout(1400)
      await page.getByRole('button', { name: 'Зупинити запис' }).click()
      await expect(page.getByRole('button', { name: 'Перезаписати' })).toBeVisible()
      if (task.imageSrc && process.env.ASSESSMENT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath('speaking.png'), scale: 'css', animations: 'disabled' })
    } else {
      await page.getByRole('textbox').fill(String(expectedAnswers[task.id]))
    }
    await expect(next).toBeEnabled({ timeout: 10_000 })
    const sent = page.waitForResponse(response => response.url().endsWith('/answer/') && response.request().method() === 'POST')
    await next.click()
    const answerResponse = await sent
    expect(answerResponse.ok(), await answerResponse.text()).toBe(true)
    attempt = await answerResponse.json()
  }

  await expect(page.getByText('Ваш орієнтовний рівень', { exact: false })).toBeVisible()
  await expect(page.locator('video')).toHaveCount(0)
  if (process.env.ASSESSMENT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath('result.png'), scale: 'css', animations: 'disabled' })
})
