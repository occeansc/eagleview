// Offline fixtures with analytically known answers, NOT live Yahoo results.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { load } = require('./load.cjs')
const T = load('lib/technicals.ts')

const DAY = 86400
const T0 = 1_700_000_000
const mk = (closes, { pad = 1, vol = 1000 } = {}) =>
  closes.map((c, i) => ({ t: T0 + i * DAY, h: c + pad, l: c - pad, c, v: typeof vol === 'function' ? vol(i) : vol }))
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`)
const rising = n => Array.from({ length: n }, (_, i) => 100 + i)

test('ATR: constant 2-point true range gives ATR 2; too few bars gives null', () => {
  near(T.wilderAtr(mk(rising(60)), 14), 2)
  assert.equal(T.wilderAtr(mk(rising(14)), 14), null)
})

test('RSI is 100 on a pure uptrend, 0 on a pure downtrend, 50 on equal ups and downs', () => {
  assert.equal(T.wilderRsi(rising(40)), 100)
  near(T.wilderRsi(rising(40).reverse()), 0)
  const zig = Array.from({ length: 41 }, (_, i) => 100 + (i % 2))
  near(T.wilderRsi(zig), 50, 3)
  assert.equal(T.wilderRsi(Array(40).fill(100)), null)
  assert.equal(T.wilderRsi(rising(10)), null)
})

test('volatility is zero for constant growth and matches the textbook formula otherwise', () => {
  near(T.realizedVol(Array.from({ length: 30 }, (_, i) => 100 * 1.01 ** i)), 0, 1e-9)
  const c = Array.from({ length: 30 }, (_, i) => (i % 2 ? 101 : 100))
  const r = []; for (let i = 10; i < 30; i++) r.push(Math.log(c[i] / c[i - 1]))
  const m = r.reduce((a, b) => a + b) / 20
  const sd = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / 19)
  near(T.realizedVol(c), sd * Math.sqrt(252) * 100)
  assert.equal(T.realizedVol(c.slice(0, 15)), null)
})

test('relative volume: last completed session over the 20 before it', () => {
  const v = Array(20).fill(1000).concat([2500])
  near(T.relativeVolume(v), 2.5)
  assert.equal(T.relativeVolume(Array(20).fill(1000)), null)
  assert.equal(T.relativeVolume(Array(20).fill(0).concat([5])), null)
  assert.equal(T.relativeVolume(Array(20).fill(1000).concat([null])), null)
  assert.equal(T.relativeVolume([...Array(10).fill(1000), null, ...Array(10).fill(1000), 900]), null)
})

test('computeTechnicals: distance from averages, 52W range and position', () => {
  const closes = rising(400)                                   // 100 … 499
  const out = T.computeTechnicals({ symbol: 'X', currency: 'USD', bars: mk(closes), partialLast: false })
  const price = 499
  near(out.price, price)
  near(out.ma20DistPct, (price / (price - 9.5) - 1) * 100)
  near(out.ma50DistPct, (price / (price - 24.5) - 1) * 100)
  near(out.ma200DistPct, (price / (price - 99.5) - 1) * 100)
  assert.equal(out.high52, 500)                                // last high = 499 + 1
  const yearBars = mk(closes).filter(b => b.t >= mk(closes)[399].t - 365 * DAY)
  assert.equal(out.low52, Math.min(...yearBars.map(b => b.l)))
  near(out.rangePos52, ((price - out.low52) / (out.high52 - out.low52)) * 100)
  near(out.fromHigh52, (price / 500 - 1) * 100)
  assert.ok(out.fromHigh52 <= 0)
  assert.equal(out.rsi14, 100)
  near(out.atr14Pct, (2 / price) * 100)
  near(out.relVolume, 1)
})

test('52W stats need a full year of history; shorter histories give null, never a mislabelled range', () => {
  const out = T.computeTechnicals({ symbol: 'IPO', currency: 'USD', bars: mk(rising(120)), partialLast: false })
  assert.equal(out.high52, null); assert.equal(out.low52, null)
  assert.equal(out.rangePos52, null); assert.equal(out.fromHigh52, null)
  assert.equal(out.ma200DistPct, null)                          // 200 sessions not available
  assert.notEqual(out.ma50DistPct, null)
})

test('an unfinished session is excluded from volume, ATR and RSI but not from the live price', () => {
  const bars = mk(rising(60), { vol: i => (i === 59 ? 50 : 1000) })
  const partial = T.computeTechnicals({ symbol: 'X', currency: 'USD', bars, partialLast: true })
  const done    = T.computeTechnicals({ symbol: 'X', currency: 'USD', bars, partialLast: false })
  near(partial.relVolume, 1)                                    // yesterday vs the 20 before it
  near(done.relVolume, 50 / 1000)                               // last bar was complete and genuinely thin
  near(partial.price, 159)
})

test('parseDailyBars drops incomplete rows, keeps blank volume as null and detects a live session', () => {
  const ts = [1000, 2000, 3000, 4000]
  const json = {
    chart: { result: [{
      meta: { currency: 'USD', currentTradingPeriod: { regular: { start: 3500, end: 5000 } } },
      timestamp: ts,
      indicators: { quote: [{
        high: [11, null, 13, 14], low: [9, 9, 11, 12], close: [10, 10, 12, 13], volume: [100, 100, null, 400],
      }] },
    }] },
  }
  const live = T.parseDailyBars(json, 'X', 4500_000)
  assert.deepEqual(live.bars.map(b => b.t), [1000, 3000, 4000])
  assert.equal(live.bars[1].v, null)
  assert.equal(live.currency, 'USD')
  assert.equal(live.partialLast, true)
  assert.equal(T.parseDailyBars(json, 'X', 9000_000).partialLast, false)    // after the close
  assert.equal(T.parseDailyBars(json, 'X', 3000_000).partialLast, false)    // before the open
  for (const bad of [null, {}, { chart: { result: [] } }, { chart: { result: [{ timestamp: [], indicators: { quote: [{}] } }] } }]) {
    assert.equal(T.parseDailyBars(bad, 'X'), null)
  }
})
