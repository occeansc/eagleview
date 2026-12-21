const { test } = require('node:test')
const assert = require('node:assert/strict')
const { load } = require('./load.cjs')
const T = load('lib/types.ts')

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`)

test('impliedChange: price minus the price the percentage move started from', () => {
  near(T.impliedChange(110, 10), 10)
  near(T.impliedChange(90, -10), -10)
  near(T.impliedChange(50, 0), 0)
  near(T.impliedChange(200, 100), 100)
  for (const [p, pct] of [[null, 5], [100, null], [undefined, 1], [0, 1], [-5, 1], [100, -100], [100, -150], [NaN, 1], [100, Infinity], ['100', 5]]) {
    assert.equal(T.impliedChange(p, pct), null, `${p} ${pct}`)
  }
})

test('formatDollarChange carries a true minus sign and no sign at zero', () => {
  assert.equal(T.formatDollarChange(4.2149), '+$4.21')
  assert.equal(T.formatDollarChange(-0.834), '−$0.83')
  assert.equal(T.formatDollarChange(1234.5), '+$1,234.50')
  assert.equal(T.formatDollarChange(0.004), '+$0.0040')
  assert.equal(T.formatDollarChange(0.00001), '$0.0000')
  assert.equal(T.formatDollarChange(0), '$0.0000')
  assert.equal(T.formatDollarChange(null), '—')
  assert.equal(T.formatDollarChange(NaN), '—')
})

const h = (ticker, m) => ({ ticker, day_pct: null, week_pct: null, month_pct: m, quarter_pct: null, half_year_pct: null, year_pct: null, five_year_pct: null, ytd_pct: null })

test('sectorSpread: median, mean, leader and laggard; outliers move the mean but not the median', () => {
  const rows = [h('A', 1), h('B', 2), h('C', 3), h('D', 4), h('E', 90)]
  const s = T.sectorSpread(rows, '1M')
  assert.equal(s.count, 5); assert.equal(s.median, 3); near(s.mean, 20)
  assert.deepEqual(s.leader, { ticker: 'E', value: 90 }); assert.deepEqual(s.laggard, { ticker: 'A', value: 1 })
  assert.equal(T.sectorSpread([...rows, h('F', 5)], '1M').median, 3.5)
})

test('sectorSpread ignores missing values and duplicates and needs three real values', () => {
  assert.equal(T.sectorSpread([h('A', 1), h('B', 2)], '1M'), null)
  assert.equal(T.sectorSpread([h('A', 1), h('B', 2), h('C', null), h('D', NaN)], '1M'), null)
  const s = T.sectorSpread([h('A', 1), h('A', 50), h('B', 2), h('C', 3), h('D', null)], '1M')
  assert.equal(s.count, 3); assert.equal(s.leader.ticker, 'C')
  assert.equal(T.sectorSpread([], '1M'), null)
  assert.equal(T.sectorSpread([h('A', 1), h('B', 2), h('C', 3)], '1D'), null)
})

test('sectorSpread ties break alphabetically so the labels are stable', () => {
  const s = T.sectorSpread([h('Z', 5), h('M', 5), h('B', 5)], '1M')
  assert.equal(s.laggard.ticker, 'B'); assert.equal(s.leader.ticker, 'Z')
})
