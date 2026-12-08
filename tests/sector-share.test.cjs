// Deterministic offline fixtures for the sector share snapshot data layer.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
function load(relative, deps = {}) {
  const filename = path.join(root, relative)
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename, compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  })
  const module = { exports: {} }
  new Function('require', 'module', 'exports', outputText)(name => deps[name] ?? require(name), module, module.exports)
  return module.exports
}
const types = load('lib/types.ts')
const history = load('lib/history.ts')
const snap = load('lib/shareSnapshot.ts', { './history': history, './types': types })
const { buildSectorSnapshotData, SECTOR_PERIODS, renderSectorSnapshot } = load('lib/sectorSnapshot.ts', { './shareSnapshot': snap, './types': types })

const sector = {
  id: 1, name: 'Semiconductors', stock_count: 6,
  day_pct: 1.2, week_pct: 3.4, month_pct: 8.1, quarter_pct: 24.62, half_year_pct: null, ytd_pct: 96.3, year_pct: 130.5, five_year_pct: 812.4,
  day_rank: 3, week_rank: 2, month_rank: 2, quarter_rank: 2, half_year_rank: 1, ytd_rank: 1, year_rank: 1, five_year_rank: 1,
  quarter_rank_change: 5, prev_quarter_pct: 22.82, breadth_3m: 79,
}
const hold = (ticker, q) => ({ ticker, quarter_pct: q })
const holdings = [hold('INTC', -4.2), hold('ARM', 88.2), hold('ON', -12.1), hold('NVDA', 61.4), hold('AVGO', 44.9), hold('WOLF', -9.8), hold('BAD', Infinity), hold('NA', null)]
const benchmarks = [{ ticker: '^IXIC', quarter_pct: 99 }, { ticker: '^GSPC', quarter_pct: 10.32 }]

test('sector snapshot data: values, rank, momentum, breadth and alpha come from stored rows', () => {
  const d = buildSectorSnapshotData(sector, holdings, benchmarks, '3M')
  assert.equal(d.value, 24.62)
  assert.equal(d.rank, 2)
  assert.equal(d.rankChange, 5)
  assert.equal(d.momentum, 1.8)
  assert.equal(d.breadth, 79)
  assert.ok(Math.abs(d.alpha - 14.3) < 1e-9)
  assert.equal(d.periodName, '3 Months')
  assert.deepEqual(d.returns.map(r => r.label), SECTOR_PERIODS)
  assert.equal(d.returns.filter(r => r.selected).length, 1)
  assert.equal(d.returns.find(r => r.label === '6M').value, null)
  assert.equal(d.returns.find(r => r.label === '5Y').value, 812.4) // large returns are never capped
})

test('leaders/laggards ignore non-finite and missing values and never overlap', () => {
  const d = buildSectorSnapshotData(sector, holdings, benchmarks, '3M')
  assert.deepEqual(d.leaders.map(h => h.ticker), ['ARM', 'NVDA', 'AVGO'])
  assert.deepEqual(d.laggards.map(h => h.ticker), ['ON', 'WOLF', 'INTC'])
  assert.equal(d.up, 3); assert.equal(d.down, 3)
  const none = buildSectorSnapshotData(sector, [hold('A', -1), hold('B', -2)], benchmarks, '3M')
  assert.deepEqual(none.leaders, [])
  assert.deepEqual(none.laggards.map(h => h.ticker), ['B', 'A'])
})

test('missing benchmark or sector value gives N/A alpha; invalid breadth stays unavailable', () => {
  assert.equal(buildSectorSnapshotData(sector, holdings, [], '3M').alpha, null)
  assert.equal(buildSectorSnapshotData({ ...sector, quarter_pct: null }, holdings, benchmarks, '3M').alpha, null)
  assert.equal(buildSectorSnapshotData({ ...sector, breadth_3m: 140 }, holdings, benchmarks, '3M').breadth, null)
  assert.equal(buildSectorSnapshotData({ ...sector, breadth_3m: NaN }, holdings, benchmarks, '3M').breadth, null)
})

test('sector renderer keeps the simplified branding and understated footer', () => {
  const source = fs.readFileSync(path.join(root, 'lib/sectorSnapshot.ts'), 'utf8')
  assert.doesNotMatch(source, /tracked\(ctx, 'EAGLEVIEW'|siteLabel/)
  assert.match(source, /Delayed data · Not investment advice/)
})

test('all eight periods match stored fields, rank direction, previous sync momentum and exact S&P symbol', () => {
  const prefixes = ['day', 'week', 'month', 'quarter', 'half_year', 'ytd', 'year', 'five_year']
  const breadthKeys = ['1d', '1w', '1m', '3m', '6m', 'ytd', '1y', '5y']
  for (const [i, period] of SECTOR_PERIODS.entries()) {
    const key = prefixes[i]
    const row = { ...sector, [`${key}_pct`]: 200 + i, [`prev_${key}_pct`]: 190 + i, [`${key}_rank`]: i + 1, [`${key}_rank_change`]: -3, [`breadth_${breadthKeys[i]}`]: 0 }
    const d = buildSectorSnapshotData(row, [], [{ ticker: 'SPY', [`${key}_pct`]: 999 }, { ticker: '^GSPC', [`${key}_pct`]: i }], period)
    assert.equal(d.value, 200 + i); assert.equal(d.rank, i + 1)
    assert.equal(d.rankChange, -3); assert.equal(d.momentum, 10)
    assert.equal(d.breadth, 0); assert.equal(d.alpha, 200)
    assert.equal(d.returns.find(r => r.selected).label, period)
  }
})

test('duplicates, zero, small populations, nonfinite operands and arithmetic overflow are not invented movers or alpha', () => {
  const d = buildSectorSnapshotData(sector, [hold('A', 1), hold('A', 1), hold('Z', 0), hold('B', -1)], benchmarks, '3M')
  assert.deepEqual(d.leaders, [{ ticker: 'A', value: 1 }])
  assert.deepEqual(d.laggards, [{ ticker: 'B', value: -1 }])
  assert.equal(d.up, 2); assert.equal(d.down, 1)
  for (const bad of [undefined, null, NaN, Infinity, -Infinity]) {
    const data = buildSectorSnapshotData({ ...sector, quarter_pct: bad }, holdings, benchmarks, '3M')
    assert.equal(data.value, null); assert.equal(data.alpha, null); assert.equal(data.momentum, null)
  }
  assert.equal(buildSectorSnapshotData({ ...sector, quarter_pct: Number.MAX_VALUE }, [], [{ ticker: '^GSPC', quarter_pct: -Number.MAX_VALUE }], '3M').alpha, null)
})

test('actual renderer preserves sync time or explicit unavailable and clean footer', async () => {
  const text = []
  const ctx = new Proxy({}, { get: (_, k) => {
    if (k === 'measureText') return s => ({ width: s.length * 10 })
    if (k === 'fillText') return s => text.push(s)
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} })
    return () => {}
  }, set: () => true })
  global.Path2D = class {}
  global.document = { createElement: () => ({ getContext: () => ctx, toBlob: cb => cb(new Blob(['fixture'])) }) }
  const data = buildSectorSnapshotData(sector, holdings, benchmarks, '3M')
  try {
    await renderSectorSnapshot({ ...data, name: 'Fixture', assetCount: 6, theme: 'dark', asOf: null })
    assert.ok(text.includes('Data timestamp unavailable'))
    assert.ok(!text.includes('bar height scaled'))
    assert.ok(text.includes('Delayed data · Not investment advice'))
    assert.ok(!text.some(s => /Synced|EAGLEVIEW|Yahoo|Stored dashboard|https?:/.test(s)))
    text.length = 0
    const stamp = new Date('2026-07-22T14:35:00Z')
    await renderSectorSnapshot({ ...data, name: 'Fixture', assetCount: 6, theme: 'light', asOf: stamp })
    assert.ok(text.some(s => s.startsWith('Jul 22, 2026 at ')))
    for (const period of ['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', '5Y']) {
      text.length = 0
      const selected = buildSectorSnapshotData(sector, holdings, benchmarks, period)
      await renderSectorSnapshot({ ...selected, name: 'Fixture', theme: 'light', asOf: stamp })
      assert.ok(text.includes(`${selected.periodName} average return`))
      if (period === '1D') assert.ok(text.includes('1 Day average return'))
      assert.ok(!text.some(s => /Rank|Mom |assets|RETURN BY PERIOD|bar height scaled/.test(s)))
    }
  } finally { delete global.document; delete global.Path2D }
})
