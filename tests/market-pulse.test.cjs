// Exercise the real TSX component with React server rendering, no test-runner deps.
// Run: node --test tests/market-pulse.test.cjs
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const root = path.resolve(__dirname, '..')
const cache = new Map()
function load(relative) {
  const filename = path.join(root, relative)
  if (cache.has(filename)) return cache.get(filename)
  const source = fs.readFileSync(filename, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  })
  const module = { exports: {} }
  const localRequire = name => name === 'next/dynamic' ? () => () => null : name === '@/lib/types' ? load('lib/types.ts')
    : name === './Icons' ? load('components/Icons.tsx') : require(name)
  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports)
  cache.set(filename, module.exports)
  return module.exports
}
const BenchmarkBar = load('components/BenchmarkBar.tsx').default
const fields = ['day_pct', 'week_pct', 'month_pct', 'quarter_pct', 'half_year_pct', 'ytd_pct', 'year_pct', 'five_year_pct']
const periods = ['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', '5Y']
const tickers = ['^GSPC', '^IXIC', '^DJI', 'EFA', 'DX-Y.NYB', 'BTC-USD']
const fixtures = tickers.map((ticker, i) => ({
  id: i + 1, ticker, name: `fixture-${i}`, updated_at: '2026-01-01T00:00:00Z',
  price: [6123.456, 20123.4, 44123, 98.1, 103.456, 102345.6789][i],
  ...Object.fromEntries(fields.map((field, j) => [field, j % 2 ? -j - 1.25 : j + 1.25])),
}))
const render = (benchmarks = fixtures, period = '1M') => renderToStaticMarkup(React.createElement(BenchmarkBar, { benchmarks, period }))

test('locks user-requested order across shuffled database rows without mutating input', () => {
  const expected = ['S&amp;P 500', 'Nasdaq', 'Dow', 'Intl Dev', 'BTC', 'DXY']
  const labels = html => [...html.matchAll(/>(S&amp;P 500|Nasdaq|Dow|Intl Dev|BTC|DXY)<\/span>/g)].map(m => m[1])
  for (const data of [[...fixtures].reverse(), [fixtures[5], ...fixtures.slice(0, 5)], fixtures]) {
    const before = data.map(row => row.ticker)
    assert.deepEqual(labels(render(data)), expected)
    assert.deepEqual(data.map(row => row.ticker), before)
    assert.deepEqual(labels(render(data, '1Y')), expected)
  }
  assert.deepEqual(labels(render(fixtures.slice(0, 4).reverse())), expected.slice(0, 4))
})

test('renders the original four and DXY/BTC as six unchanged-style tiles', () => {
  const html = render()
  for (const label of ['S&amp;P 500', 'Nasdaq', 'Dow', 'Intl Dev', 'DXY', 'BTC']) assert.ok(html.includes(`>${label}</span>`), label)
  assert.equal((html.match(/class="bench-tile /g) || []).length, 6)
  assert.match(html, /grid-cols-2 sm:grid-cols-3 lg:grid-cols-6/)
  assert.match(html, /rounded-\[20px\]/)
  assert.doesNotMatch(html, /DXY: US Dollar Index|Synced with sector data|BTC trades 24\/7/)
})
test('every period selects and formats its actual return for all six tiles', () => {
  periods.forEach((period, i) => {
    const value = fixtures[0][fields[i]]
    const expected = `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`
    const html = render(fixtures, period)
    assert.equal(html.split(expected).length - 1, 6, period)
  })
})
test('null stays a dash, zero stays +0.00%, negatives retain their sign', () => {
  const data = fixtures.map(row => ({ ...row, month_pct: null }))
  data[4].month_pct = 0
  data[5].month_pct = -2.5
  const html = render(data)
  assert.equal((html.match(/>—<\/span>/g) || []).length, 4)
  assert.match(html, /\+0\.00%/)
  assert.match(html, /-2\.50%/)
  assert.doesNotMatch(html, /NaN|undefined/)
})
test('empty and pre-migration four-row datasets remain supported', () => {
  assert.equal(render([]), '')
  assert.equal((render(fixtures.slice(0, 4)).match(/class="bench-tile /g) || []).length, 4)
})

const priceLabels = html => [...html.matchAll(/<span class="[^"]*text-\[8px\][^"]*">([^<]*)<\/span>/g)].map(match => match[1])
test('latest prices use two decimals and grouping, with dollars only for EFA/BTC', () => {
  const html = render()
  assert.deepEqual(priceLabels(html), ['6,123.46', '20,123.40', '44,123.00', '$98.10', '$102,345.68', '103.46'])
  assert.match(html, /text-right text-\[8px\].*text-slate-400 dark:text-slate-500/)
  assert.equal((html.match(/width="13" height="13"/g) || []).length, 6)
})
test('price/index level is invariant while all eight return periods change', () => {
  for (const period of periods) assert.deepEqual(priceLabels(render(fixtures, period)), priceLabels(render()))
})
test('null, missing, nonfinite and nonpositive prices display dashes, never invented quotes', () => {
  const data = fixtures.map((row, i) => ({ ...row, price: [null, undefined, NaN, Infinity, 0, -1][i] }))
  assert.deepEqual(priceLabels(render(data)), Array(6).fill('—'))
  assert.doesNotMatch(render(data), /NaN|undefined|Infinity|\$0\.00/)
})

test('whole cards are six semantic named dialog buttons with no extra share-icon controls', () => {
  const html=render()
  assert.equal((html.match(/<button /g)||[]).length,6)
  assert.equal((html.match(/aria-haspopup="dialog"/g)||[]).length,6)
  for(const name of ['S&amp;P 500','Nasdaq','Dow','Intl Dev','BTC','DXY']) assert.ok(html.includes(`aria-label="Share ${name} market pulse snapshot"`))
  assert.match(html,/focus-visible:ring-2/)
})
test('nonfinite and overflow dashboard returns do not render invalid numbers', () => {
  const data=fixtures.map((row,i)=>({...row,month_pct:[undefined,NaN,Infinity,-Infinity,Number.MAX_VALUE*2,null][i]}))
  const html=render(data)
  assert.equal((html.match(/>—<\/span>/g)||[]).length,6)
  assert.doesNotMatch(html,/NaN|Infinity|undefined/)
})
