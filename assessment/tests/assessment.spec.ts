import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { classifyAttention, createAttentionTracker } from '../app/attention'
import type { Answer, Attempt, AttentionObservation } from '../shared/assessment'

const route = '/english-assessment/'
const api = route + 'api/attempts/'
const review = route + 'api/review/'
const reviewKey = process.env.ASSESSMENT_REVIEW_KEY || 'playwright-local-review-key-not-for-deployment'
const reviewer = { Authorization: 'Bearer ' + reviewKey }

async function invite(request: APIRequestContext, candidate: string) {
  const response = await request.post(review + 'invitations/', { headers: reviewer, data: { candidate } })
  expect(response.status(), await response.text()).toBe(201)
  return (await response.json()).code as string
}

async function start(request: APIRequestContext, candidate: string) {
  const code = await invite(request, candidate)
  return request.post(api, { data: { cameraReady: true, consent: true, code } })
}
const expectedAnswers: Record<string, number | string> = {
  'read-o1': 1, 'read-o2': 2, 'read-o3': 3,
  'listen-o1': 0, 'listen-o2': 'Tracing rivers to their fountains makes the most charming of travels.', 'listen-o3': 1,
  'read-h1': 1, 'read-h2': 3, 'read-h3': 2,
  'listen-h1': 'He gave the discussion up with a slight shrug of the shoulders.',
  'listen-h2': 0, 'listen-h3': 'The suggestion he had laughed at was not so entirely foolish as he had been pleased to consider it.',
  'read-odd-word': 2, 'read-word-context': 1, 'read-real-word': 3,
  'write-email': 'Hello, I registered for the evening course, but my manager has changed my shifts. I now work on Tuesday evenings. Could I move to a different group? I am available on Mondays or Thursdays after six. Thank you for your help. I look forward to hearing from you.',
  'write-opinion': 'I think turning some parking spaces into small parks would make our town more pleasant. For example, parents could sit near the library while children wait for their activities. More trees would provide shade during hot weather, and visitors could spend more time on the street. However, people who cannot walk far might find it harder to visit local shops. I would keep accessible parking near the busiest places and try the change on just one street to learn what works.',
  'write-photo': 'Several passengers are waiting at a railway station under a high arched roof. In the foreground, two people are talking beside a small rolling suitcase. Other travellers are walking toward the end of the platform. The railway tracks curve away on the right, and daylight comes through the large windows ahead. A departure board and a clock hang above the waiting area. A train might arrive shortly.',
}

const observedGaze = {
  observedMs: 2600,
  sideways: { count: 1, durationMs: 2100 },
  down: { count: 0, durationMs: 0 },
  up: { count: 0, durationMs: 0 },
} satisfies AttentionObservation

async function submit(request: APIRequestContext, attempt: Attempt, value: Answer, attention?: AttentionObservation) {
  return request.post(api + attempt.id + '/answer/', {
    data: { taskId: attempt.task!.id, value, cameraReady: true, attention },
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
  expect(classifyAttention(sample(['eyeLookInLeft', 'eyeLookOutRight']))).toBe('sideways')
  expect(classifyAttention(sample(['eyeLookDownLeft', 'eyeLookDownRight']))).toBe('down')
  expect(classifyAttention(sample(['eyeLookUpLeft', 'eyeLookUpRight']))).toBe('up')
  expect(classifyAttention(sample(['eyeBlinkLeft']))).toBe('blink')
  expect(classifyAttention(sample([], []))).toBe('missing')
  expect(classifyAttention(sample([], [landmarks, landmarks]))).toBe('multiple')
})

test('counts sustained directional episodes without counting interruptions or brief glances', () => {
  const tracker = createAttentionTracker()
  for (let now = 0; now <= 2200; now += 220) tracker.sample('sideways', now)
  expect(tracker.snapshot().sideways).toEqual({ count: 1, durationMs: 2200 })

  tracker.interrupt()
  for (let now = 10_000; now <= 11_320; now += 220) tracker.sample('down', now)
  tracker.sample('missing', 11_540)
  for (let now = 11_760; now <= 13_080; now += 220) tracker.sample('down', now)
  expect(tracker.snapshot().down).toEqual({ count: 0, durationMs: 0 })

  for (let now = 13_300; now <= 15_280; now += 220) tracker.sample('up', now)
  expect(tracker.snapshot().up).toEqual({ count: 1, durationMs: 1980 })
  expect(tracker.snapshot().observedMs).toBeLessThan(8000)
})

function speakingFixture(taskId: string) {
  const override = taskId === 'speak-photo' ? process.env.ASSESSMENT_QA_PHOTO_WAV : process.env.ASSESSMENT_QA_OPINION_WAV
  return override || resolve('public/media/listen-o1.wav')
}

test('requires camera readiness and never exposes the answer key', async ({ request }) => {
  expect((await request.post(api, { data: { cameraReady: false } })).ok()).toBe(false)
  expect((await request.post(api, { data: { cameraReady: true, consent: true } })).status()).toBe(401)
  const started = await start(request, 'QA Camera gate')
  expect(started.ok()).toBe(true)
  const attempt = await started.json() as Attempt
  expect(attempt.total).toBe(20)
  expect(attempt.task).toMatchObject({ kind: 'choice', skill: 'reading' })
  expect(attempt.task).not.toHaveProperty('key')
  expect(attempt.task).not.toHaveProperty('answer')
  const endpoint = api + attempt.id + '/answer/'
  const value = expectedAnswers[attempt.task!.id]
  expect((await request.post(endpoint, { data: { taskId: attempt.task!.id, value, cameraReady: false } })).ok()).toBe(false)
  expect((await submit(request, attempt, 17)).status()).toBe(400)
  const invalidGaze = { ...observedGaze, sideways: { count: 1, durationMs: observedGaze.observedMs + 1 } }
  expect((await submit(request, attempt, value, invalidGaze)).status()).toBe(400)
  const first = await submit(request, attempt, value)
  expect(first.ok()).toBe(true)
  const replay = await submit(request, attempt, value)
  expect(await replay.json()).toEqual(await first.json())
})

test('scores all 20 tasks and summarizes accepted gaze observations once', async ({ request }) => {
  if (process.env.ASSESSMENT_CHECK_AI) test.setTimeout(265_000)
  const started = await start(request, 'QA Full assessment')
  expect(started.ok()).toBe(true)
  let attempt = await started.json() as Attempt
  const counts = { reading: 0, listening: 0, writing: 0, speaking: 0 }
  const formats = new Set<string>()

  while (attempt.task) {
    const task = attempt.task
    const first = attempt.position === 1
    counts[task.skill] += 1
    if (task.format) formats.add(task.format)
    if (task.audioSrc) {
      expect(task).not.toHaveProperty('transcript')
      const clip = await request.get(route.slice(0, -1) + task.audioSrc)
      expect(clip.ok()).toBe(true)
      expect((await clip.body()).subarray(0, 4).toString()).toBe('RIFF')
    }
    if (task.imageSrc) {
      expect(task).not.toHaveProperty('context')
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
    if (first) await new Promise(resolve => setTimeout(resolve, observedGaze.observedMs))
    const attention = first || task.kind === 'writing' || task.kind === 'dictation' ? observedGaze : undefined
    const response = await submit(request, attempt, value, attention)
    expect(response.ok(), await response.text()).toBe(true)
    const next = await response.json() as Attempt
    if (first) expect(await (await submit(request, attempt, value, attention)).json()).toEqual(next)
    attempt = next
  }

  expect(counts).toEqual({ reading: 9, listening: 6, writing: 3, speaking: 2 })
  expect(formats).toEqual(new Set(['odd-word', 'word-in-context', 'real-word', 'photo-description']))
  expect(attempt.result?.attention).toEqual({ ...observedGaze, tasksObserved: 1 })
  expect(attempt.result?.level).toMatch(/^[ABC][12]$/)
  expect(attempt.result?.skills.reading.score).toBe(100)
  expect(attempt.result?.skills.listening.score).toBe(100)
  const archived = await request.get(review + 'attempts/' + attempt.id + '/', { headers: reviewer })
  expect(archived.ok()).toBe(true)
  const detail = await archived.json()
  expect(detail).toMatchObject({ status: 'completed', answerCount: 20, result: attempt.result })
  expect(detail.answers.filter((entry: { task: { kind: string } }) => entry.task.kind === 'speaking')).toHaveLength(2)
  if (process.env.ASSESSMENT_CHECK_AI) {
    expect(attempt.result?.basis).toBe('ai')
    expect(attempt.result?.skills.writing.level).toMatch(/^[ABC][12]$/)
    expect(attempt.result?.skills.speaking.level).toMatch(/^[ABC][12]$/)
    expect(attempt.result?.analysis).toEqual({
      strengths: expect.stringMatching(/[А-Яа-яІіЇїЄєҐґ]/u),
      priority: expect.stringMatching(/[А-Яа-яІіЇїЄєҐґ]/u),
      practice: expect.stringMatching(/[А-Яа-яІіЇїЄєҐґ]/u),
    })
  }
})

test('one-use invitations, server-side interruption and private review archive', async ({ request, page }) => {
  expect((await request.get(review + 'attempts/')).status()).toBe(401)
  expect((await request.post(review + 'invitations/', { data: { candidate: 'Invalid' } })).status()).toBe(401)
  const candidate = 'QA Archived participant'
  const code = await invite(request, candidate)
  expect((await request.post(api, { data: { code, cameraReady: true, consent: false } })).status()).toBe(400)
  const startData = { code, cameraReady: true, consent: true }
  const started = await request.post(api, { data: startData })
  expect(started.ok()).toBe(true)
  expect((await request.post(api, { data: startData })).status()).toBe(401)
  const first = await started.json() as Attempt
  const canvas = await page.evaluate(() => {
    const snapshot = document.createElement('canvas')
    snapshot.width = 16
    snapshot.height = 16
    return snapshot.toDataURL('image/jpeg').split(',')[1]
  })
  const endpoint = api + first.id + '/'
  expect((await request.post(endpoint + 'events/', { data: { kind: 'gaze', detail: 'sideways', taskId: first.task!.id, photo: canvas } })).status()).toBe(204)
  expect((await request.post(endpoint + 'events/', { data: { kind: 'clipboard', detail: 'paste', taskId: first.task!.id } })).status()).toBe(204)
  const answer = await submit(request, first, expectedAnswers[first.task!.id])
  expect(answer.ok()).toBe(true)
  const second = await answer.json() as Attempt
  expect((await request.post(endpoint + 'interrupt/', { data: { reason: 'tab-hidden' } })).status()).toBe(204)
  expect((await submit(request, second, expectedAnswers[second.task!.id])).status()).toBe(410)
  const detailPath = review + 'attempts/' + first.id + '/'
  expect((await request.get(detailPath)).status()).toBe(401)
  const detail = await (await request.get(detailPath, { headers: reviewer })).json()
  expect(detail).toMatchObject({ candidate, status: 'interrupted', reason: 'tab-hidden', answerCount: 1 })
  expect(detail.events).toEqual([
    expect.objectContaining({ kind: 'gaze', detail: 'sideways', position: 1, photo: canvas }),
    expect.objectContaining({ kind: 'clipboard', detail: 'paste', position: 1 }),
  ])
  await page.goto(route + 'review/')
  await page.getByLabel('Ключ викладача').fill(reviewKey)
  await page.getByRole('button', { name: 'Увійти' }).click()
  await page.getByRole('button', { name: new RegExp(candidate) }).first().click()
  await expect(page.getByTestId('review-detail')).toContainText('Вкладка стала неактивною')
  await expect(page.getByTestId('review-detail').getByRole('img', { name: /Погляд убік/ })).toBeVisible()
  expect((await request.delete(detailPath, { headers: reviewer })).status()).toBe(204)
  expect((await request.get(detailPath, { headers: reviewer })).status()).toBe(404)
})

async function prepare(page: Page, code?: string) {
  await page.getByRole('button', { name: 'Перевірити обладнання' }).click()
  if (code) await page.getByLabel('Іменний код запрошення').fill(code)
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
  expect(await credits.text()).toContain('Kristoffer Trolle')
  if (process.env.ASSESSMENT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath('intro.png'), scale: 'css', animations: 'disabled' })
  await prepare(page, await invite(page.request, 'QA Camera permission'))
  await expect(page.getByRole('button', { name: 'Почати тест', exact: true })).toBeDisabled()
  await expect(page.getByText(/дозвіл|відхилено|дозвольте/i).first()).toBeVisible()
})

test('completes the browser flow with live face analysis and records speech', async ({ page }, testInfo) => {
  const portrait = process.env.ASSESSMENT_QA_PORTRAIT
  test.skip(!portrait, 'Requires the MediaPipe test portrait and network access to the model')
  test.setTimeout(process.env.ASSESSMENT_CHECK_AI ? 280_000 : 115_000)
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
  await prepare(page, await invite(page.request, 'QA Browser assessment'))
  const start = page.getByRole('button', { name: 'Почати тест', exact: true })
  await expect(start).toBeEnabled({ timeout: 36_000 })
  if (process.env.ASSESSMENT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath('equipment.png'), scale: 'css', animations: 'disabled' })

  const taskResponse = page.waitForResponse(response => response.url().endsWith('/api/attempts/') && response.request().method() === 'POST')
  await start.click()
  let attempt = await (await taskResponse).json() as Attempt

  while (attempt.task) {
    const task = attempt.task
    const last = attempt.position === attempt.total
    const next = page.getByRole('button', { name: last ? 'Отримати результат' : 'Далі', exact: true })
    if (task.audioSrc) {
      const clip = page.locator('audio[aria-label="Аудіо завдання"]')
      await expect.poll(() => clip.evaluate(element => (element as HTMLAudioElement).duration)).toBeGreaterThan(0)
    }
    if (task.options) {
      await page.getByRole('radio').nth(Number(expectedAnswers[task.id])).check()
      if (attempt.position === 1) {
        expect(await page.evaluate(() => document.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })))).toBe(false)
        await page.waitForTimeout(700)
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
      if (task.format === 'photo-description') {
        await expect(page.locator('img[src$="/station-platform.webp"]')).toBeVisible()
        if (process.env.ASSESSMENT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath('photo-writing.png'), scale: 'css', animations: 'disabled' })
      }
    }
    await expect(next).toBeEnabled({ timeout: 10_000 })
    const sent = page.waitForResponse(response => response.url().endsWith('/answer/') && response.request().method() === 'POST',
      { timeout: last && process.env.ASSESSMENT_CHECK_AI ? 240_000 : 30_000 })
    await next.click()
    const answerResponse = await sent
    expect(answerResponse.ok(), await answerResponse.text()).toBe(true)
    attempt = await answerResponse.json()
  }

  await expect(page.getByText('Ваш орієнтовний рівень', { exact: false })).toBeVisible()
  await expect(page.getByTestId('attention-report')).toBeVisible()
  await expect(page.getByTestId('attention-sideways')).toBeVisible()
  expect(attempt.result?.attention?.sideways.count).toBe(0)
  if (process.env.ASSESSMENT_CHECK_AI) await expect(page.getByTestId('analysis-report')).toBeVisible()
  await expect(page.locator('video')).toHaveCount(0)
  if (process.env.ASSESSMENT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath('result.png'), scale: 'css', animations: 'disabled' })

  await page.getByRole('button', { name: 'Пройти ще раз' }).click()
  await prepare(page, await invite(page.request, 'QA Browser interruption'))
  await expect(start).toBeEnabled({ timeout: 36_000 })
  const resumed = page.waitForResponse(response => response.url().endsWith('/api/attempts/') && response.request().method() === 'POST')
  await start.click()
  const interruptedAttempt = await (await resumed).json() as Attempt
  await expect(page.getByTestId('submit-answer')).toBeVisible()
  const interrupted = page.waitForResponse(response => response.url().endsWith('/interrupt/'))
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect((await interrupted).status()).toBe(204)
  await expect(page.getByTestId('interrupted-attempt')).toContainText('залишили вкладку')
  const details = await page.request.get(review + 'attempts/' + interruptedAttempt.id + '/', { headers: reviewer })
  expect(await details.json()).toMatchObject({ status: 'interrupted', reason: 'tab-hidden' })
})
