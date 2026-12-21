const { test } = require('node:test')
const assert = require('node:assert/strict')
const { load } = require('./load.cjs')
const { assertFeed } = load('lib/feed.ts')

const withPhase = (phase, fn) => { const o = process.env.NEXT_PHASE; if (phase) process.env.NEXT_PHASE = phase; else delete process.env.NEXT_PHASE; try { fn() } finally { if (o === undefined) delete process.env.NEXT_PHASE; else process.env.NEXT_PHASE = o } }

test('an empty or failed feed stops the render at runtime so the last good page keeps serving', () => {
  withPhase('', () => {
    assert.throws(() => assertFeed(0), /unavailable/)
    assert.throws(() => assertFeed(5, new Error('db down')), /unavailable/)
    assert.throws(() => assertFeed(0, { message: 'x' }, true), /unavailable/)
    assert.doesNotThrow(() => assertFeed(3))
    assert.doesNotThrow(() => assertFeed(0, null, true))      // zero rows is a real answer for some pages
  })
})

test('the production build never fails on an unreachable feed', () => {
  withPhase('phase-production-build', () => {
    assert.doesNotThrow(() => assertFeed(0))
    assert.doesNotThrow(() => assertFeed(0, new Error('db down')))
  })
})
