import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './helpers.mjs'

const { RateLimiter } = await load('api/limits')

test('failures are limited, forgiven attempts are not counted', () => {
  const limiter = new RateLimiter()
  for (let i = 0; i < 50; i += 1) { limiter.hit('a', 3, 60_000); limiter.forgive('a') }
  for (let i = 0; i < 3; i += 1) limiter.hit('a', 3, 60_000)
  assert.throws(() => limiter.hit('a', 3, 60_000), error => error.getStatus() === 429)
  limiter.hit('b', 3, 60_000)
})
