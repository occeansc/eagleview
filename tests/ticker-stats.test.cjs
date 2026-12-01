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
const { yahooPriceToBook, yahoo200DayAverage } = load('lib/ticker-stats.ts')
const KeyStats = load('components/TickerKeyStats.tsx').default
const fixture = {
  marketCap: '3.45T', peRatio: 32.1, week52High: 192.88,
  priceToBook: 14.2567, twoHundredDayAverage: 123.4567,
  nextEarnings: '2027-02-17', earningsTime: 'amc',
}
const render = (info = fixture, loading = false) => renderToStaticMarkup(React.createElement(KeyStats, { info, loading }))

test('real Key Stats component preserves two-column tile design and exact three-row order', () => {
  const html = render()
  const labels = [...html.matchAll(/<p class="[^"]*text-\[8px\][^"]*">([^<]*)<\/p>/g)].map(m => m[1])
  assert.deepEqual(labels, ['Key Stats', 'Market Cap', 'P/E Ratio', 'P/B Ratio', '200D MA', '52W High', 'Next Earnings'])
  assert.match(html, /grid grid-cols-2 gap-2.5/)
  assert.equal((html.match(/rounded-\[12px\] px-3 py-2.5 bg-slate-50 dark:bg-white\/5 border border-slate-200\/60 dark:border-white\/10/g) || []).length, 6)
  for (const value of ['3.45T', '32.1x', '14.26x', '$123.46', '$192.88', 'Wed, Feb 17', 'AMC']) assert.ok(html.includes(value), value)
  assert.doesNotMatch(html, /123\.46%/)
})
test('six loading placeholders and missing/invalid data do not invent values', () => {
  assert.equal((render(null, true).match(/h-14 rounded-\[12px\]/g) || []).length, 6)
  for (const value of [null, undefined, NaN, Infinity, -Infinity, 0, -2, '12']) {
    const html = render({ ...fixture, priceToBook: value, twoHundredDayAverage: value })
    assert.equal((html.match(/>N\/A<\/p>/g) || []).length, 2)
    assert.doesNotMatch(html, /NaN|Infinity|undefined/)
  }
  assert.equal((render(null).match(/>N\/A<\/p>/g) || []).length, 2)
  assert.equal((render({ marketCap: '1B' }).match(/>N\/A<\/p>/g) || []).length, 2)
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
test('200D MA maps actual USD price, never distance, formatted strings or another currency', () => {
  assert.equal(yahoo200DayAverage({ currency: 'USD', twoHundredDayAverage: { raw: 123.4567 } }), 123.4567)
  for (const currency of [undefined, 'EUR', 'GBP', 'GBp']) assert.equal(yahoo200DayAverage({ currency, twoHundredDayAverage: { raw: 100 } }), null)
  for (const invalid of [undefined, null, 0, -1, NaN, Infinity, '123']) assert.equal(yahoo200DayAverage({ currency: 'USD', twoHundredDayAverage: { raw: invalid } }), null)
  assert.equal(yahoo200DayAverage({ currency: 'USD', twoHundredDayAverageChangePercent: { raw: 0.2 } }), null)
})

// Run GET with strictly intercepted provider requests. Any unexpected URL fails.
async function withProvider({ statsFail = false, profileFail = false, invalidEquity = false } = {}, run) {
  const original = global.fetch
  const urls = []
  global.fetch = async url => {
    url = String(url)
    urls.push(url)
    if (url === 'https://fc.yahoo.com') return new Response('', { status: 404, headers: { 'set-cookie': 'A3=offline-fixture; Path=/' } })
    if (url === 'https://query1.finance.yahoo.com/v1/test/getcrumb') return new Response('offline-fixture-crumb')
    const parsed = new URL(url)
    assert.ok(['query1.finance.yahoo.com', 'query2.finance.yahoo.com'].includes(parsed.hostname), `Unexpected network request: ${parsed.origin}`)
    assert.match(parsed.pathname, /^\/v10\/finance\/quoteSummary\//)
    const modules = parsed.searchParams.get('modules')
    let result
    if (modules === 'assetProfile,summaryProfile,summaryDetail') {
      if (profileFail) return new Response('{}', { status: 503 })
      result = {
        assetProfile: { longBusinessSummary: 'Fixture Corporation is a software company. It develops software.', industry: 'Software' },
        summaryDetail: { currency: 'USD', marketCap: { fmt: '3.45T' }, trailingPE: { raw: 32.1 }, fiftyTwoWeekHigh: { raw: 192.88 }, twoHundredDayAverage: { raw: 123.4567 }, twoHundredDayAverageChangePercent: { raw: 0.99 } },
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
    assert.equal(data.twoHundredDayAverage, 123.4567)
    assert.equal(data.marketCap, '3.45T')
    assert.match(render(data), /14\.26x/)
    assert.match(render(data), /\$123\.46/)
    const count = urls.length
    const second = await GET(request('FIXTURE'), { params: { symbol: 'FIXTURE' } })
    assert.equal(second.headers.get('X-Cache'), 'HIT')
    assert.deepEqual(await second.json(), data)
    assert.equal(urls.length, count)
  })
})
test('statistics failure cannot remove old stats or 200D MA; invalid equity becomes null', async () => {
  for (const options of [{ statsFail: true }, { invalidEquity: true }]) {
    await withProvider(options, async GET => {
      const data = await (await GET(request('FAIL'), { params: { symbol: 'FAIL' } })).json()
      assert.equal(data.priceToBook, null)
      assert.equal(data.twoHundredDayAverage, 123.4567)
      assert.equal(data.marketCap, '3.45T')
      assert.equal(data.peRatio, 32.1)
      assert.equal(data.week52High, 192.88)
      assert.equal(data.nextEarnings, null)
    })
  }
})
test('profile failure leaves independently fetched P/B intact and missing MA null', async () => {
  await withProvider({ profileFail: true }, async GET => {
    const data = await (await GET(request('FAIL'), { params: { symbol: 'FAIL' } })).json()
    assert.equal(data.priceToBook, 14.2567)
    assert.equal(data.twoHundredDayAverage, null)
    assert.match(render(data), /N\/A/)
  })
})
