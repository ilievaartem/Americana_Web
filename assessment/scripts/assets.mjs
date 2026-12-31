// Puts the MediaPipe runtime and models next to the app, so a student's browser contacts no third party.
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const target = resolve(root, 'public/mediapipe')
const source = 'https://storage.googleapis.com/mediapipe-models/'
const models = [
  ['face_landmarker.task', 'face_landmarker/face_landmarker/float16/1/face_landmarker.task', '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'],
  ['efficientdet_lite0.tflite', 'object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite', '4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993'],
]
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

await mkdir(target, { recursive: true })
await cp(resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm'), resolve(target, 'wasm'), { recursive: true })
for (const [name, path, expected] of models) {
  const file = resolve(target, name)
  const present = await readFile(file).then(hash, () => '')
  if (present === expected) continue
  const response = await fetch(source + path)
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (hash(bytes) !== expected) throw new Error(`${name}: unexpected checksum`)
  await writeFile(file, bytes)
}
console.log('MediaPipe assets are ready')
