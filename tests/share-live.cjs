// Opt-in READ-ONLY Yahoo integration probe; not part of offline npm test.
// node tests/share-live.cjs <scratch-output-directory>
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
function load(file, deps = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText
  const m = { exports: {} }
  new Function('require', 'module', 'exports', code)(n => deps[n] ?? require(n), m, m.exports)
  return m.exports
}
const history = load('lib/history.ts')
const { GET } = load('app/api/history/[symbol]/route.ts', { '@/lib/history': history })
const out = path.resolve(process.argv[2]); fs.mkdirSync(out, { recursive: true })
;(async () => {
  let failures = 0
  for (const range of history.HISTORY_RANGES) {
    const res = await GET(new Request(`http://localhost/api/history/AAPL?range=${range}`), { params: { symbol: 'AAPL' } })
    const data = await res.json()
    fs.writeFileSync(path.join(out, `live-AAPL-${range}.json`), JSON.stringify(data, null, 2))
    if (res.status !== 200) { failures++; console.log(JSON.stringify({ range, status: res.status, error: data.error })); continue }
    const change = history.computeChange(data)
    console.log(JSON.stringify({ symbol: data.symbol, range, status: res.status, bars: data.points.length, first: data.points[0], last: data.points.at(-1), previousClose: data.previousClose, price: data.price, change, timezone: data.timezone }))
    if (!change || data.price !== data.points.at(-1)[1]) failures++
  }
  process.exitCode = failures ? 1 : 0
})().catch(err => { console.error(err); process.exitCode = 1 })
