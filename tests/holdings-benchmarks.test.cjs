const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
function load(file, deps = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => deps[name] ?? require(name), module, module.exports)
  return module.exports
}
const types = load('lib/types.ts')
const { benchmarkLayout, holdingBreadth, finiteReturn } = load('lib/holdingsComparison.ts', { './types': types })
const b = (ticker, value = 2) => ({ticker, quarter_pct: value})
const ids = rows => rows.map(row => row.ticker)
test('both requested benchmarks lead unordered data, with no duplicate tickers', () => {
  const result = benchmarkLayout([b('BTC'), b('^IXIC'), b('^GSPC'), b('^IXIC'), b('DXY')], 5, '3M')
  assert.deepEqual(ids(result.lead), ['^GSPC', '^IXIC'])
  assert.deepEqual(ids(result.extra), ['BTC', 'DXY'])
})
test('missing either primary falls back to first two unique input identifiers; zero/one/two work', () => {
  for (const rows of [[], [b('ONLY')], [b('BTC'), b('^IXIC')], [b('BTC'), b('^GSPC'), b('DXY')], [b('BTC'), b('BTC'), b('DXY')]]) {
    const result = benchmarkLayout(rows, null, '3M')
    assert.deepEqual(ids(result.lead), [...new Set(ids(rows))].slice(0, 2))
    assert.equal(new Set(ids([...result.lead, ...result.extra])).size, new Set(ids(rows)).size)
  }
})
test('fixed all-input scale retains tiny signed ratios and handles zero, nonfinite and extremes', () => {
  assert.equal(benchmarkLayout([b('small', -2), b('hidden', 100)], 10, '3M').absMax, 100)
  assert.equal(benchmarkLayout([b('small', .00001)], 0, '3M').absMax, .00001)
  assert.equal(benchmarkLayout([b('zero', 0), b('bad', Infinity)], NaN, '3M').absMax, 1)
  assert.equal(benchmarkLayout([b('large', -Number.MAX_VALUE)], Number.MAX_VALUE, '3M').absMax, Number.MAX_VALUE)
  assert.equal(finiteReturn(Infinity), null)
})
test('breadth counts positive, negative, flat and unavailable independently, never invents down or up', () => {
  assert.deepEqual(holdingBreadth([b('up', 3), b('down', -1), b('flat', 0), b('unknown', null), b('bad', NaN), b('inf', Infinity)], '3M'), {up:1,down:1,flat:1,unknown:3})
  assert.deepEqual(holdingBreadth([], '3M'), {up:0,down:0,flat:0,unknown:0})
})

test('sector header breadth block never exceeds three lines', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'components/HoldingsModal.tsx'), 'utf8')
  const start = source.indexOf('data-testid="sector-header-breadth"')
  const end = source.indexOf('Badges keep their own row')
  assert.ok(start > 0 && end > start, 'breadth block found')
  const m = [source.slice(start, end)]
  // counts row, bar, caption — unavailable/flat are folded into those, never a fourth line.
  assert.doesNotMatch(m[0], /\{counts\.unknown\} unavailable/)
  assert.match(m[0], /text-\[13px\] font-bold/)
  assert.doesNotMatch(m[0], /n\/a/)
  assert.match(source, /counts\.unknown === 0 && breadth !== null/)
})

test('signed percentages use a true minus, and a value that rounds to zero carries no sign', () => {
  const { formatSigned } = types
  assert.equal(formatSigned(1.436, 2, '%'), '+1.44%')
  assert.equal(formatSigned(-0.02, 2, '%'), '−0.02%')
  assert.equal(formatSigned(-0.04, 1, '%'), '0.0%')
  assert.equal(formatSigned(0, 1, 'pp'), '0.0pp')
  assert.equal(formatSigned(-123456.78, 1, '%'), '−123456.8%')
  for (const digits of [0, 1, 2]) {
    const zero = digits ? `0.${'0'.repeat(digits)}` : '0'
    for (const value of [0, -0, Number.MIN_VALUE, -Number.MIN_VALUE]) assert.equal(formatSigned(value, digits), zero)
    for (const value of [null, undefined, NaN, Infinity, -Infinity]) assert.equal(formatSigned(value, digits), '—')
    for (const value of [Number.MAX_VALUE, -Number.MAX_VALUE]) {
      const text = formatSigned(value, digits)
      assert.ok(text.startsWith(value < 0 ? '−' : '+'))
      assert.doesNotMatch(text, /Infinity|NaN|e\+/)
    }
  }
  assert.equal(formatSigned(-0.004, 2, '%'), '0.00%')
  assert.equal(formatSigned(0.004, 2, '%'), '0.00%')
  assert.equal(formatSigned(-0.005, 2, '%'), '−0.01%')
  assert.equal(formatSigned(0.005, 2, '%'), '+0.01%')
  assert.equal(formatSigned(-0.05, 1, '%'), '−0.1%')
  assert.equal(formatSigned(0.05, 1, '%'), '+0.1%')
  assert.equal(formatSigned(-0.15, 1), '−0.2')
  assert.equal(formatSigned(1.005, 2), '+1.01')
  assert.equal(formatSigned(-1.005, 2), '−1.01')
  assert.equal(formatSigned(-0.5, 0), '−1')
  assert.equal(formatSigned(-0.02), '−0.02')
})

test('popup raw momentum preserves symmetric threshold boundaries without changing default consumers', () => {
  for (const value of [-0.051, -0.05, -0.049, 0, 0.049, 0.05, 0.051]) {
    const sector = {quarter_pct:value, prev_quarter_pct:0}
    assert.equal(types.getMomentumDelta(sector, '3M', false), value)
    assert.equal(types.getMomentumDelta(sector, '3M'), Math.round(value * 10) / 10)
  }
  for (const value of [null, NaN, Infinity, -Infinity]) assert.equal(types.getMomentumDelta({quarter_pct:value,prev_quarter_pct:0}, '3M', false), null)
  assert.equal(types.getMomentumDelta({quarter_pct:Number.MAX_VALUE,prev_quarter_pct:-Number.MAX_VALUE}, '3M', false), null)
})

test('breadth caption is centred under the bar and a ~zero momentum reads "Mom Flat"', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'components/HoldingsModal.tsx'), 'utf8')
  assert.match(src, /whitespace-nowrap text-center text-\[10px\][^"]*"\s+role="group"/)
  assert.match(src, /'Mom Flat'/)
})
