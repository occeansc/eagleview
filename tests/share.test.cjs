// Deterministic offline fixtures; these are NOT live provider verification.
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
test('share renderer omits the removed dashboard-return disclaimer', () => {
  const source = fs.readFileSync(path.join(root, 'lib/shareSnapshot.ts'), 'utf8')
  assert.doesNotMatch(source, /Stored dashboard returns|May differ from chart period/)
  assert.doesNotMatch(source, /Yahoo bar|Price change, not total return|tracked\(ctx, 'EAGLEVIEW'|input\.siteLabel,/)
  assert.match(source, /asOf \?\? 'Timestamp unavailable', 450\), PAD, 1308/)
  assert.match(source, /Delayed data · Not investment advice/)
})

const history = load('lib/history.ts')
const { HISTORY_RANGES, RANGE_QUERY, RANGE_LABEL, isHistoryRange, isHistorySymbol, downsample, parseYahooChart, computeChange } = history
const chart = (times, closes, meta = {}) => ({ chart: { result: [{ timestamp: times, indicators: { quote: [{ close: closes }] }, meta: { symbol: 'AAPL', currency: 'USD', exchangeTimezoneName: 'America/New_York', ...meta } }] } })
const seconds = s => Date.parse(s) / 1000

test('all eight fixed provider intervals; YTD includes previous December; strict inputs', () => {
  for (const r of HISTORY_RANGES) { assert.ok(RANGE_QUERY[r].range && RANGE_QUERY[r].interval); assert.ok(RANGE_LABEL[r]); assert.ok(isHistoryRange(r)) }
  assert.equal(RANGE_QUERY.YTD.range, '2y')
  for (const r of ['10Y', '__proto__', undefined]) assert.equal(isHistoryRange(r), false)
  for (const s of ['AAPL', 'BRK-B', 'BTC-USD']) assert.ok(isHistorySymbol(s))
  for (const s of ['../../etc', 'https://evil', 'A?x', 'A%2fB', 'A'.repeat(13), '', '^GSPC']) assert.equal(isHistorySymbol(s), false)
})
test('parser filters invalid closes, sorts/deduplicates bars; quote cannot diverge from line', () => {
  const out = parseYahooChart(chart([4, 2, 3, 1, 4], [12, null, 0, 10, 12], { regularMarketPrice: 99, chartPreviousClose: 9 }), 'AAPL', '1M')
  assert.deepEqual(out.points, [[1, 10], [4, 12]])
  assert.equal(out.price, 12)
  assert.equal(out.previousClose, null)
  assert.equal(out.timezone, 'America/New_York')
})
test('reject mismatched identity/currency/timezone/errors/malformed and unbounded data', () => {
  for (const value of [null, {}, chart([1], [10]), chart([1, 2], [null, null]), chart([1, 2], [10]), chart([1, 2], [10, 12], { symbol: 'MSFT' }), chart([1, 2], [10, 12], { currency: 'GBP' }), chart([1, 2], [10, 12], { exchangeTimezoneName: 'Bad/Zone' }), chart([1, 2], [10, 12], { symbol: {} }), chart(Array(20001).fill(1), Array(20001).fill(1))]) assert.equal(parseYahooChart(value, 'AAPL', '1M'), null)
  const value = chart([1, 2], [10, 12]); value.chart.error = { code: 'Error' }
  assert.equal(parseYahooChart(value, 'AAPL', '1M'), null)
})
test('1D requires prior close; other periods compare actual drawn endpoints, never quote', () => {
  const base = { points: [[1, 100], [2, 110]], price: 120, previousClose: 80 }
  assert.equal(computeChange({ ...base, range: '3M' }).abs, 10)
  assert.equal(computeChange({ ...base, range: '1D' }).pct, 37.5)
  for (const range of ['1D', 'YTD']) assert.equal(computeChange({ ...base, range, previousClose: null }), null)
  assert.equal(computeChange({ ...base, range: '1D', previousClose: NaN }), null)
  assert.equal(computeChange({ ...base, range: '1D', points: [[1, 10]] }), null)
  const d = parseYahooChart(chart([1, 2], [10, 12], { chartPreviousClose: 8 }), 'AAPL', '1D')
  assert.equal(computeChange(d).pct, 50)
})
test('YTD uses actual previous-year session close, not Yahoo chartPreviousClose or Jan open', () => {
  const times = ['2025-12-30T21:00Z', '2025-12-31T21:00Z', '2026-01-02T21:00Z', '2026-03-09T20:00Z'].map(seconds)
  const out = parseYahooChart(chart(times, [70, 80, 100, 120], { chartPreviousClose: 1 }), 'AAPL', 'YTD', 240, Date.parse('2026-03-10T12:00Z'))
  assert.equal(out.previousClose, 80)
  assert.equal(out.points[0][0], times[2])
  assert.equal(computeChange(out).pct, 50)
  const missing = parseYahooChart(chart(times.slice(2), [100, 120], { chartPreviousClose: 1 }), 'AAPL', 'YTD', 240, Date.parse('2026-03-10T12:00Z'))
  assert.equal(computeChange(missing), null)
})
test('YTD year boundary follows exchange timezone, not UTC or fixed DST offset', () => {
  const times = ['2026-01-01T00:30Z', '2026-01-02T21:00Z', '2026-07-01T20:00Z'].map(seconds)
  const out = parseYahooChart(chart(times, [80, 100, 120]), 'AAPL', 'YTD', 240, Date.parse('2026-07-02T12:00Z'))
  assert.equal(out.previousClose, 80, 'UTC Jan 1 is still December 31 in New York')
  assert.equal(out.points.length, 2)
})
test('sampling is strictly bounded and retains first/last/high/low', () => {
  const pts = Array.from({ length: 1000 }, (_, i) => [i, 100 + Math.sin(i / 20) * 10 + (i === 333 ? 50 : 0) - (i === 777 ? 40 : 0)])
  for (const cap of [4, 12, 240]) {
    const out = downsample(pts, cap)
    assert.ok(out.length <= cap)
    for (const i of [0, 333, 777, 999]) assert.ok(out.some(p => p[0] === i))
    for (let i = 1; i < out.length; i++) assert.ok(out[i][0] > out[i - 1][0])
  }
})
function route() { return load('app/api/history/[symbol]/route.ts', { '@/lib/history': history }) }
const request = (symbol = 'AAPL', query = 'range=3M') => [new Request(`http://localhost/api/history/${symbol}?${query}`), { params: { symbol } }]
test('real GET rejects invalid/unbounded/duplicate/unknown parameters before network', async () => {
  const original = global.fetch; global.fetch = () => { throw Error('Network forbidden') }
  try {
    const { GET } = route()
    for (const args of [request('../bad'), request('ß'), request('AAPL', 'range=10Y'), request('AAPL', 'range=1D&range=1M'), request('AAPL', 'host=evil'), request('AAPL', `range=${'x'.repeat(600)}`)]) assert.equal((await GET(...args)).status, 400)
  } finally { global.fetch = original }
})
test('real GET fixed-host fetch, redirect denial, coalescing, warm cache and 502 isolation', async () => {
  const original = global.fetch; let calls = 0
  global.fetch = async (url, opts) => {
    calls++; assert.equal(new URL(url).hostname, 'query1.finance.yahoo.com'); assert.equal(opts.redirect, 'error'); assert.equal(opts.cache, 'no-store'); assert.ok(opts.signal)
    await new Promise(r => setTimeout(r, 5))
    return Response.json(chart([1, 2], [10, 12]))
  }
  try {
    const { GET } = route()
    const [a, b] = await Promise.all([GET(...request()), GET(...request())])
    assert.equal(a.status, 200); assert.equal(b.status, 200); assert.equal(calls, 1)
    assert.equal((await a.json()).price, 12)
    const cached = await GET(...request()); assert.equal(cached.headers.get('X-Cache'), 'HIT'); assert.equal(calls, 1)
    global.fetch = async () => new Response('unavailable', { status: 429 })
    const failed = await GET(...request('FAIL')); assert.equal(failed.status, 502); assert.equal(failed.headers.get('Cache-Control'), 'no-store')
  } finally { global.fetch = original }
})
test('provider timeout aborts both attempts instead of hanging', async () => {
  const original = global.fetch, originalTimeout = global.setTimeout
  let aborted = 0
  global.setTimeout = (fn, ms, ...args) => originalTimeout(fn, ms === 6000 ? 1 : ms, ...args)
  global.fetch = async (_url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => { aborted++; reject(new Error('Aborted')) }, { once: true })
  })
  try {
    assert.equal((await route().GET(...request())).status, 502)
    assert.equal(aborted, 2)
  } finally { global.fetch = original; global.setTimeout = originalTimeout }
})
test('unique concurrent requests are bounded; saturation returns noncached 503', async () => {
  const original = global.fetch
  const releases = []
  global.fetch = async () => new Promise(resolve => releases.push(() => resolve(Response.json(chart([1, 2], [10, 12])))))
  try {
    const { GET } = route()
    const tasks = Array.from({ length: 16 }, (_, i) => GET(...request(`A${i}`)))
    const busy = await GET(...request('EXTRA'))
    assert.equal(busy.status, 503)
    assert.equal(busy.headers.get('Cache-Control'), 'no-store')
    // Fixtures use AAPL identity, deliberately rejected for A0..A15. Release
    // both host attempts, then verify every pending request terminates.
    releases.splice(0).forEach(release => release())
    await new Promise(resolve => setImmediate(resolve))
    releases.splice(0).forEach(release => release())
    assert.ok((await Promise.all(tasks)).every(r => r.status === 502))
  } finally { global.fetch = original }
})
test('real GET refuses oversized advertised and streamed provider bodies', async () => {
  const original = global.fetch
  try {
    for (const response of [() => new Response('x', { headers: { 'Content-Length': '2000001' } }), () => new Response('x'.repeat(2000001))]) {
      global.fetch = async () => response()
      assert.equal((await route().GET(...request())).status, 502)
    }
  } finally { global.fetch = original }
})
