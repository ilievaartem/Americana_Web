import { expect, type APIRequestContext, type Page } from '@playwright/test'
import type { Task } from '../../shared/assessment'

export const route = '/english-assessment/'
export const api = route + 'api/'
export const teacherKey = process.env.ASSESSMENT_REVIEW_KEY!
export type Message = { to: string; raw: string; text: string }

export async function signIn(request: APIRequestContext) {
  expect((await request.post(api + 'teacher/session/', { data: { key: teacherKey } })).status()).toBe(204)
}
export async function invite(request: APIRequestContext, body: object = {}) {
  await signIn(request)
  const response = await request.post(api + 'teacher/invitations/', { data: { candidate: 'Test Student', ...body } })
  expect(response.status(), await response.text()).toBe(201)
  const { link, invitation } = await response.json()
  return { link: link as string, token: (link as string).split('#invite=')[1], id: invitation.id as string }
}
export async function mailTo(request: APIRequestContext, address: string, count = 1): Promise<Message[]> {
  let found: Message[] = []
  await expect.poll(async () => {
    found = (await (await request.get(process.env.TEST_MESSAGES_URL!)).json() as Message[]).filter(message => message.to === address)
    return found.length
  }, { timeout: 20_000 }).toBeGreaterThanOrEqual(count)
  return found
}

/** Replaces the camera and microphone. A drawn face image exercises the real detector; a tone is recorded as speech. */
export async function mockMedia(page: Page, face = '') {
  await page.addInitScript(source => {
    const state = window as unknown as { cameraMode: string }
    state.cameraMode = 'face'
    if (typeof MediaRecorder === 'undefined') {
      // WebKit on Windows has no recorder. The upload path is still tested with a minimal WAV file.
      class FakeRecorder extends EventTarget {
        static isTypeSupported = () => true
        state = 'inactive'
        mimeType = 'audio/wav'
        ondataavailable?: (event: { data: Blob }) => void
        onstop?: () => void
        start() { this.state = 'recording' }
        stop() {
          this.state = 'inactive'
          const bytes = new Uint8Array(1044)
          bytes.set(new TextEncoder().encode('RIFF0000WAVE'))
          this.ondataavailable?.({ data: new Blob([bytes], { type: 'audio/wav' }) })
          this.onstop?.()
        }
      }
      Object.assign(window, { MediaRecorder: FakeRecorder })
    }
    // Playwright's WebKit for Windows has no media streams either, so there a stream is an object with one live track.
    const streams = typeof MediaStream !== 'undefined' && typeof AudioContext !== 'undefined'
    if (!streams) {
      const track = Object.assign(new EventTarget(), { kind: 'audio', readyState: 'live', muted: false, stop: () => undefined })
      class FakeStream { getTracks = () => [track]; getAudioTracks = () => [track]; getVideoTracks = () => [] }
      Object.assign(window, { MediaStream: FakeStream })
    }
    const media = {
      getUserMedia: async (constraints: MediaStreamConstraints) => {
        if (!streams) return new MediaStream()
        const output = new MediaStream()
        if (constraints.video) {
          const canvas = document.createElement('canvas')
          canvas.width = 640
          canvas.height = 480
          const image = new Image()
          image.src = source
          await image.decode()
          const context = canvas.getContext('2d')!
          const place = (x: number) => context.drawImage(image, x, 0, 480 * image.width / image.height, 480)
          const [track] = canvas.captureStream(12).getVideoTracks()
          const timer = window.setInterval(() => {
            if (track.readyState === 'ended') return window.clearInterval(timer)
            context.fillStyle = '#' + (Date.now() % 2 ? 'aaa' : 'aab')
            context.fillRect(0, 0, 640, 480)
            if (state.cameraMode === 'face') place((640 - 480 * image.width / image.height) / 2)
            if (state.cameraMode === 'two') { place(-20); place(320) }
          }, 80)
          output.addTrack(track)
        }
        const audio = new AudioContext()
        const target = audio.createMediaStreamDestination()
        const tone = audio.createOscillator()
        tone.connect(target)
        tone.start()
        void audio.resume()
        output.addTrack(target.stream.getAudioTracks()[0])
        return output
      },
    }
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = media.getUserMedia as MediaDevices['getUserMedia']
    else Object.defineProperty(navigator, 'mediaDevices', { value: media })
  }, face)
}

/** Answers whatever is on screen through the real controls. Correctness does not matter here. */
export async function answerOnScreen(page: Page, task: Task) {
  const form = page.locator(`form[data-task="${task.id}"]`)
  await expect(form).toBeVisible()
  switch (task.kind) {
    case 'choice': await form.getByRole('radio').first().check(); break
    case 'words': await form.getByRole('checkbox').first().check(); break
    case 'gaps': await form.getByRole('textbox').first().fill('a'); break
    case 'order': for (let left = task.options!.length; left > 0; left -= 1) await form.getByRole('button', { name: /, додати$/ }).first().click(); break
    case 'multipart':
      for (let part = 0; part < task.parts!.length; part += 1) {
        await form.locator(`input[name="part-${part}"]`).first().check()
        const next = form.getByRole('button', { name: 'Наступна репліка' })
        if (task.parts![0].audioSrc && part < task.parts!.length - 1) await next.click()
      }
      break
    case 'speaking':
      await form.getByRole('button', { name: 'Почати запис' }).click()
      await page.waitForTimeout(900)
      await form.getByRole('button', { name: 'Зупинити запис' }).click()
      await expect(form.getByLabel('Ваш голосовий запис')).toBeVisible()
      break
    default: await form.getByRole('textbox').fill('Many peoples like this place because it is quiet and there are a lot of trees near the river.')
  }
}
