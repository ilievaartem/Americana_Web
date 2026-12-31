import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const digest = (value: string) => createHash('sha256').update(value).digest()
export const newToken = () => randomBytes(24).toString('base64url')
export const isToken = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{32}$/.test(value)
export const sameSecret = (first: string, second: string) => timingSafeEqual(digest(first), digest(second))

/** AES-256-GCM for recordings, snapshots and queued emails at rest. */
export class Vault {
  private readonly key: Buffer
  constructor(secret: string) { this.key = createHash('sha256').update('assessment-data:' + secret).digest() }

  seal(value: string): Buffer {
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce)
    const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
    return Buffer.concat([nonce, cipher.getAuthTag(), body])
  }

  open(sealed: Uint8Array): string {
    const data = Buffer.from(sealed)
    const decipher = createDecipheriv('aes-256-gcm', this.key, data.subarray(0, 12))
    decipher.setAuthTag(data.subarray(12, 28))
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8')
  }
}
