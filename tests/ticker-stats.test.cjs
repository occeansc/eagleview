// Offline fixtures, NOT live Yahoo results. Execute real mapping, route and TSX.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const root = path.resolve(__dirname, '..')
function loader() {
  const cache = new Map()
  function load(relative) {
    if (cache.has(relative)) return cache.get(relative)
    const filename = path.join(root, relative)
    const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      fileName: filename,
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    })
    const module = { exports: {} }
    const localRequire = name => name.startsWith('@/lib/') ? load(`${name.slice(2)}.ts`)
      : name === './Icons' ? load('components/Icons.tsx') : require(name)
    new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports)
    cache.set(relative, module.exports)
    return module.exports
  }
  return load
}
const load = loader()
const { yahooPriceToBook } = load('lib/ticker-stats.ts')
const KeyStats = load('components/TickerKeyStats.tsx').default
const technicals = {
  price: 150, currency: 'USD', volatility20: 38.456, atr14Pct: 2.34, rsi14: 61.7, relVolume: 1.83,
  ma20DistPct: 3.21, ma50DistPct: -1.04, ma200DistPct: 12.5,
  high52: 192.88, low52: 98.1, rangePos52: 55, fromHigh52: -22.2, asOf: '2026-12-18T14:30:00.000Z',
}
const fixture = {
  marketCap: '3.45T', peRatio: 32.1,
  priceToBook: 14.2567, technicals,
  nextEarnings: '2027-02-17', earningsTime: 'amc',
}
const render = (info = fixture, loading = false) => renderToStaticMarkup(React.createElement(KeyStats, { info, loading }))

test('Key Stats keeps the tile design; Trading Stats follows in fixed order', () => {
  const html = render()
  const labels = [...html.matchAll(/<p class="[^"]*text-\[8px\][^"]*">([^<]*)<\/p>/g)].map(m => m[1])
  assert.deepEqual(labels, ['Key Stats', 'Market Cap', 'P/E Ratio', 'P/B Ratio', 'Next Earnings', 'Trading Stats',
    'Volatility · 20D ann.', 'ATR · 14D', 'Relative Volume', 'RSI · 14D', 'Distance from average', '52W Range'])
  assert.match(html, /grid grid-cols-2 gap-2.5/)
  for (const value of ['3.45T', '32.1x', '14.26x', 'Wed, Feb 17', 'AMC', '38.5%', '2.3%', '1.83x', '>62<',
    '+3.2%', '−1.0%', '+12.5%', '−22.2% from high', '$98.10', '$192.88']) assert.ok(html.includes(value), value)
  assert.doesNotMatch(html, /200D MA|52W High|NaN|Infinity|undefined/)
})
test('loading shows ten placeholders; missing or invalid data never invents values', () => {
  assert.equal((render(null, true).match(/h-14 rounded-\[12px\]/g) || []).length, 10)
  for (const value of [null, undefined, NaN, Infinity, -Infinity, '12']) {
    const html = render({ ...fixture, priceToBook: value, technicals: { ...technicals, volatility20: value, atr14Pct: value, relVolume: value, rsi14: value, ma20DistPct: value, ma50DistPct: value, ma200DistPct: value, rangePos52: value, fromHigh52: value, low52: value, high52: value } })
    assert.equal((html.match(/>N\/A<\/p>/g) || []).length, 1 + 4 + 3)
    assert.doesNotMatch(html, /NaN|Infinity|undefined/)
  }
  assert.equal((render(null).match(/>N\/A<\/p>/g) || []).length, 1 + 4 + 3)
  assert.equal((render({ marketCap: '1B' }).match(/>N\/A<\/p>/g) || []).length, 1 + 4 + 3)
})
test('52W prices are only shown for USD quotes; the percentages still show', () => {
  const html = render({ ...fixture, technicals: { ...technicals, currency: 'EUR' } })
  assert.doesNotMatch(html, /\$98\.10|\$192\.88/)
  assert.match(html, /−22\.2% from high/)
})
test('existing earnings timing badges and weekday survive extraction', () => {
  assert.match(render({ ...fixture, earningsTime: 'bmo' }), /BMO/)
  assert.doesNotMatch(render({ ...fixture, earningsTime: 'unspecified' }), /BMO|AMC/)
})
test('P/B requires finite positive provider ratio AND positive book equity per share', () => {
  assert.equal(yahooPriceToBook({ priceToBook: { raw: 14.2567 }, bookValue: { raw: 8.5 } }), 14.2567)
  for (const invalid of [undefined, null, 0, -1, NaN, Infinity, '8.5']) {
    assert.equal(yahooPriceToBook({ priceToBook: { raw: 12 }, bookValue: { raw: invalid } }), null)
    assert.equal(yahooPriceToBook({ priceToBook: { raw: invalid }, bookValue: { raw: 8 } }), null)
  }
  assert.equal(yahooPriceToBook(null), null)
  assert.equal(yahooPriceToBook({ priceToBook: { fmt: '12x' }, bookValue: { raw: 8 } }), null)
})
// Run GET with strictly intercepted provider requests. Any unexpected URL fails.
function chartFixture() {
  const n = 420, end = Math.floor(Date.now() / 1000) - 3 * 86400
  const timestamp = Array.from({ length: n }, (_, i) => end - (n - 1 - i) * 86400)
  const close = Array.from({ length: n }, (_, i) => 100 + i)
  return { chart: { result: [{
    meta: { currency: 'USD', currentTradingPeriod: { regular: { start: 1, end: 2 } } }, timestamp,
    indicators: { quote: [{ high: close.map(c => c + 1), low: close.map(c => c - 1), close, volume: close.map(() => 1000) }] },
  }] } }
}
async function withProvider({ statsFail = false, profileFail = false, invalidEquity = false, chartFail = false } = {}, run) {
  const original = global.fetch
  const urls = []
  global.fetch = async url => {
    url = String(url)
    urls.push(url)
    if (url === 'https://fc.yahoo.com') return new Response('', { status: 404, headers: { 'set-cookie': 'A3=offline-fixture; Path=/' } })
    if (url === 'https://query1.finance.yahoo.com/v1/test/getcrumb') return new Response('offline-fixture-crumb')
    const parsed = new URL(url)
    assert.ok(['query1.finance.yahoo.com', 'query2.finance.yahoo.com'].includes(parsed.hostname), `Unexpected network request: ${parsed.origin}`)
    if (parsed.pathname.startsWith('/v8/finance/chart/')) {
      assert.equal(parsed.searchParams.get('range'), '2y'); assert.equal(parsed.searchParams.get('interval'), '1d')
      return chartFail ? new Response('{}', { status: 503 }) : Response.json(chartFixture())
    }
    assert.match(parsed.pathname, /^\/v10\/finance\/quoteSummary\//)
    const modules = parsed.searchParams.get('modules')
    let result
    if (modules === 'assetProfile,summaryProfile,summaryDetail') {
      if (profileFail) return new Response('{}', { status: 503 })
      result = {
        assetProfile: { longBusinessSummary: 'Fixture Corporation is a software company. It develops software.', industry: 'Software' },
        summaryDetail: { currency: 'USD', marketCap: { fmt: '3.45T' }, trailingPE: { raw: 32.1 }, fiftyTwoWeekHigh: { raw: 192.88 }, twoHundredDayAverage: { raw: 123.4567 } },
      }
    } else if (modules === 'calendarEvents') {
      result = { calendarEvents: { earnings: { earningsDate: [] } } }
    } else if (modules === 'defaultKeyStatistics') {
      if (statsFail) return new Response('{}', { status: 503 })
      result = { defaultKeyStatistics: { priceToBook: { raw: 14.2567 }, bookValue: { raw: invalidEquity ? -8 : 8 } } }
    } else assert.fail(`Unexpected modules: ${modules}`)
    return Response.json({ quoteSummary: { result: [result], error: null } })
  }
  // Profile failure needs no description fallback network: test it separately
  // below by intercepting the existing webpage fallback as unavailable.
  if (profileFail) {
    const providerFetch = global.fetch
    global.fetch = async url => String(url).startsWith('https://finance.yahoo.com/quote/')
      ? new Response('', { status: 503 }) : providerFetch(url)
  }
  try { await run(loader()('app/api/ticker-info/[symbol]/route.ts').GET, urls) }
  finally { global.fetch = original }
}
const request = symbol => ({ url: `https://offline.invalid/api/ticker-info/${symbol}` })
test('real GET maps provider fields into JSON, warm cache and rendered component', async () => {
  await withProvider({}, async (GET, urls) => {
    const first = await GET(request('FIXTURE'), { params: { symbol: 'FIXTURE' } })
    assert.equal(first.headers.get('X-Cache'), 'MISS')
    const data = await first.json()
    assert.equal(data.priceToBook, 14.2567)
    assert.equal(data.marketCap, '3.45T')
    assert.equal(data.technicals.currency, 'USD')
    assert.equal(data.technicals.price, 519)
    assert.equal(data.technicals.high52, 520)
    assert.ok(Math.abs(data.technicals.atr14Pct - (2 / 519) * 100) < 1e-9)
    assert.equal(data.technicals.rsi14, 100)
    assert.equal('week52High' in data || 'twoHundredDayAverage' in data, false)
    assert.match(render(data), /14\.26x/)
    assert.match(render(data), /\$520\.00/)
    const count = urls.length
    const second = await GET(request('FIXTURE'), { params: { symbol: 'FIXTURE' } })
    assert.equal(second.headers.get('X-Cache'), 'HIT')
    assert.deepEqual(await second.json(), data)
    assert.equal(urls.length, count)
  })
})
test('statistics failure cannot remove other stats; invalid equity becomes null', async () => {
  for (const options of [{ statsFail: true }, { invalidEquity: true }]) {
    await withProvider(options, async GET => {
      const data = await (await GET(request('FAIL'), { params: { symbol: 'FAIL' } })).json()
      assert.equal(data.priceToBook, null)
      assert.equal(data.technicals.price, 519)
      assert.equal(data.marketCap, '3.45T')
      assert.equal(data.peRatio, 32.1)
      assert.equal(data.nextEarnings, null)
    })
  }
})
test('profile failure leaves independently fetched P/B and technicals intact', async () => {
  await withProvider({ profileFail: true }, async GET => {
    const data = await (await GET(request('FAIL'), { params: { symbol: 'FAIL' } })).json()
    assert.equal(data.priceToBook, 14.2567)
    assert.equal(data.marketCap, null)
    assert.equal(data.technicals.price, 519)
    assert.match(render(data), /N\/A|—/)
  })
})
test('chart failure removes only the trading stats', async () => {
  await withProvider({ chartFail: true }, async GET => {
    const data = await (await GET(request('NOCHART'), { params: { symbol: 'NOCHART' } })).json()
    assert.equal(data.technicals, null)
    assert.equal(data.priceToBook, 14.2567)
    assert.equal(data.marketCap, '3.45T')
    const html = render(data)
    assert.equal((html.match(/>N\/A<\/p>/g) || []).length, 4 + 3)
    assert.doesNotMatch(html, /NaN|undefined/)
  })
})
