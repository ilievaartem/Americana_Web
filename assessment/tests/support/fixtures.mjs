// Downloads MediaPipe's own test portrait. It is used only on this computer and is not stored in Git.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const file = resolve(import.meta.dirname, '../fixtures/portrait.jpg')
if (!existsSync(file)) {
  const response = await fetch('https://storage.googleapis.com/mediapipe-assets/portrait.jpg')
  if (!response.ok) throw new Error('Portrait: HTTP ' + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (createHash('sha256').update(bytes).digest('hex') !== 'a6f11efaa834706db23f275b6115058fa87fc7f14362681e6abe14e82749de3e') throw new Error('Portrait: unexpected checksum')
  mkdirSync(resolve(file, '..'), { recursive: true })
  writeFileSync(file, bytes)
}
