import { HttpException, HttpStatus } from '@nestjs/common'

/** Fixed-window counters in memory: enough for one local API process. */
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; until: number }>()

  hit(key: string, limit: number, windowMs: number) {
    const now = Date.now()
    if (this.windows.size > 5000) for (const [name, entry] of this.windows) if (entry.until <= now) this.windows.delete(name)
    let entry = this.windows.get(key)
    if (!entry || entry.until <= now) this.windows.set(key, entry = { count: 0, until: now + windowMs })
    entry.count += 1
    if (entry.count > limit) throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS)
  }

  /** Takes one attempt back, so correct sign-ins never lock the teacher out. */
  forgive(key: string) {
    const entry = this.windows.get(key)
    if (entry) entry.count -= 1
  }
}
export const limiter = new RateLimiter()
