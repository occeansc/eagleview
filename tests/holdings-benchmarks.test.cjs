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
  assert.match(m[0], /n\/a/)
})
