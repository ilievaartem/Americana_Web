import { expect, test } from '@playwright/test'
import { classifyFace, createMonitor, observationsOf, type ObservedEvent } from '../app/monitor'
import type { StartedAttempt } from '../shared/assessment'
import { api, invite, route, signIn } from './support/helpers'

test.beforeEach(({}, info) => test.skip(info.project.name !== 'chromium', 'Not browser specific'))

test('teacher endpoints need a session, JSON writes and a correct key', async ({ request, playwright, baseURL }) => {
  const anonymous = await playwright.request.newContext({ baseURL })
  for (const path of ['overview', 'items', 'events/1/photo', 'attempts/00000000-0000-4000-8000-000000000000', 'attempts/00000000-0000-4000-8000-000000000000/audio/0']) {
    expect((await anonymous.get(`${api}teacher/${path}/`)).status(), path).toBe(401)
  }
  expect((await anonymous.post(api + 'teacher/invitations/', { data: {} })).status()).toBe(401)
  expect((await anonymous.post(api + 'teacher/session/', { data: { key: 'wrong' } })).status()).toBe(401)
  await signIn(request)
  const signed = await request.post(api + 'teacher/session/', { data: { key: process.env.ASSESSMENT_REVIEW_KEY } })
  expect(signed.headers()['set-cookie']).toMatch(/HttpOnly/)
  expect(signed.headers()['set-cookie']).toMatch(/SameSite=Strict/)
  // A form on another site can only send these content types.
  expect((await request.post(api + 'teacher/invitations/', { form: { candidate: 'x' } })).status()).toBe(415)
  expect((await request.get(api + 'teacher/overview/')).status()).toBe(200)
  expect((await request.delete(api + 'teacher/session/')).status()).toBe(204)
  expect((await request.get(api + 'teacher/overview/')).status()).toBe(401)
  await anonymous.dispose()
})

test('one student cannot reach another student’s attempt', async ({ request }) => {
  const start = async () => (await request.post(api + 'attempts/', { data: { token: (await invite(request)).token, consent: true, cameraReady: true } })).json() as Promise<StartedAttempt>
  const [one, two] = [await start(), await start()]
  const cross = await request.get(`${api}attempts/${one.id}/`, { headers: { 'X-Attempt-Key': two.key } })
  expect(cross.status()).toBe(401)
  expect((await request.get(`${api}attempts/${one.id}/`)).status()).toBe(401)
  expect((await request.get(`${api}attempts/${one.id}/`, { headers: { 'X-Attempt-Key': one.key } })).status()).toBe(200)
  expect(JSON.stringify(one)).not.toMatch(/"(why|accepted|correct|level|transcript|context)"/)
})

test('responses carry privacy headers and repeated requests are limited', async ({ request }) => {
  const page = await request.get(route)
  expect(page.headers()['content-security-policy']).toContain("default-src 'self'")
  expect(page.headers()['x-robots-tag']).toBe('noindex, nofollow')
  expect((await request.get(api + 'health/')).headers()['cache-control']).toBe('no-store')
  const { token } = await invite(request, { email: 'limit@example.test', settings: { verifyEmail: true } })
  const codes = []
  for (let i = 0; i < 6; i += 1) codes.push((await request.post(api + 'invitation/code/', { data: { token } })).status())
  expect(codes).toEqual([204, 204, 204, 204, 204, 429])
  expect((await request.post(api + 'invitation/', { data: { token: "' OR 1=1 --" } })).status()).toBe(401)
})

test('face signals', () => {
  const landmarks = Array.from({ length: 264 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }))
  landmarks[33].x = 0.4
  landmarks[263].x = 0.6
  const sample = (names: string[], faces = [landmarks]) => ({ faceLandmarks: faces, facialTransformationMatrixes: [],
    faceBlendshapes: [{ categories: names.map(categoryName => ({ categoryName, displayName: '', score: 0.8, index: 0 })), headIndex: 0, headName: '' }] })
  expect(classifyFace(sample([]))).toBe('center')
  expect(classifyFace(sample(['eyeLookInLeft', 'eyeLookOutRight']))).toBe('sideways')
  expect(classifyFace(sample(['eyeLookDownLeft', 'eyeLookDownRight']))).toBe('down')
  expect(classifyFace(sample(['eyeBlinkLeft']))).toBe('blink')
  expect(classifyFace(sample([], []))).toBe('missing')
  expect(classifyFace(sample([], [landmarks, landmarks]))).toBe('multiple')
})

test('only sustained behaviour becomes an event', () => {
  const events: ObservedEvent[] = []
  const monitor = createMonitor(event => events.push(event))
  let now = 10_000
  const feed = (signal: Parameters<typeof observationsOf>[0], ms: number, phone = 0, typing = false) => {
    for (const end = now + ms; now < end; now += 200) monitor.sample(observationsOf(signal, phone, typing), now, () => 'photo')
  }
  feed('sideways', 2000); feed('center', 2000)
  expect(events).toEqual([])
  feed('sideways', 2000); feed('blink', 400); feed('sideways', 2000); feed('center', 2000)
  expect(events).toHaveLength(1)
  expect(events[0]).toMatchObject({ kind: 'looked-away', detail: 'sideways', photo: 'photo' })
  expect(events[0].confidence).toBeLessThan(1)
  feed('down', 6000, 0, true); feed('center', 2000)
  expect(events).toHaveLength(1)
  feed('center', 2400, .7); feed('missing', 4000); monitor.flush()
  expect(events.slice(1).map(event => event.kind)).toEqual(['phone', 'face-missing'])
  expect(events[1].confidence).toBeLessThanOrEqual(.7)
  feed('multiple', 130_000)
  expect(events.filter(event => event.kind === 'multiple-faces')).toHaveLength(2)
})
