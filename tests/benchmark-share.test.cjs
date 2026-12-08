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
const sectorHelpers = load('lib/sectorSnapshot.ts', { './shareSnapshot': snap, './types': types })

const {buildBenchmarkSnapshotData: build, renderBenchmarkSnapshot: render, BENCHMARK_META: meta} = load('lib/benchmarkSnapshot.ts', {'./types': types, './shareSnapshot': snap, './sectorSnapshot': sectorHelpers})

const fields = ['day_pct','week_pct','month_pct','quarter_pct','half_year_pct','ytd_pct','year_pct','five_year_pct']
const periods = sectorHelpers.SECTOR_PERIODS
const fixture = {ticker:'^GSPC', name:'S&P 500', price:6123.45, updated_at:'2026-07-22T14:35:00Z', ...Object.fromEntries(fields.map((f,i)=>[f, (i%2?-1:1)*(i+1.234)]))}
test('all six exact symbols retain truthful units, independent values, eight stored periods and period-invariant price', () => {
  assert.deepEqual(Object.keys(meta), ['^GSPC','^IXIC','^DJI','EFA','BTC-USD','DX-Y.NYB'])
  for (const ticker of Object.keys(meta)) {
    const row={...fixture,ticker}
    for (const [i,p] of periods.entries()) {
      const data=build(row,p)
      assert.equal(data.ticker,ticker)
      assert.equal(data.name,meta[ticker].name)
      assert.equal(data.unit,meta[ticker].unit)
      assert.equal(data.price, ['EFA','BTC-USD'].includes(ticker)?'$6,123.45':'6,123.45')
      assert.equal(data.value,row[fields[i]])
      assert.deepEqual(data.returns.map(r=>r.value),fields.map(f=>row[f]))
      assert.deepEqual(data.returns.filter(r=>r.selected).map(r=>r.label),[p])
      assert.equal(data.asOf.getTime(),new Date(row.updated_at).getTime())
      assert.equal(Object.hasOwn(data,'holdings'),false)
    }
  }
})
test('missing/nonfinite/overflow values become unavailable; zero and large finite moves survive without caps', () => {
  for (const bad of [undefined,null,NaN,Infinity,-Infinity,Number.MAX_VALUE*2,'12']) {
    const data=build({...fixture,quarter_pct:bad,price:bad,updated_at:'invalid'},'3M')
    assert.equal(data.value,null); assert.equal(data.price,'N/A'); assert.equal(data.asOf,null)
  }
  for (const value of [0,250,-200,Number.MAX_VALUE,-Number.MAX_VALUE]) assert.equal(build({...fixture,quarter_pct:value},'3M').value,value)
  for (const price of [0,-1]) assert.equal(build({...fixture,price},'3M').price,'N/A')
  for (const updated_at of [undefined,null,'']) assert.equal(build({...fixture,updated_at},'3M').asOf,null)
})
test('real benchmark renderer paints only selected instrument, honest timestamp and unchanged price across both themes/eight periods', async () => {
  const text=[]
  const ctx=new Proxy({}, { get:(_,k)=> {
    if(k==='measureText') return s=>({width:s.length*10})
    if(k==='fillText') return s=>text.push(s)
    if(k==='createLinearGradient'||k==='createRadialGradient') return ()=>({addColorStop(){}})
    return ()=>{}
  },set:()=>true})
  global.Path2D=class {}
  let canvas
  global.document={createElement:()=>canvas={getContext:()=>ctx,toBlob:cb=>cb(new Blob(['fixture']))}}
  try {
    for(const ticker of Object.keys(meta)) for(const theme of ['light','dark']) for(const period of periods) {
      text.length=0
      const data=build({...fixture,ticker},period)
      await render({...data,theme})
      assert.equal(canvas.width,1080);assert.equal(canvas.height,1350)
      assert.ok(text.includes(meta[ticker].name));assert.ok(!text.includes(ticker));assert.ok(text.includes(data.price))
      assert.ok(text.some(t=>t.startsWith('Jul 22, 2026 at ')))
      assert.ok(!text.includes('bar height scaled'));assert.ok(text.includes('Delayed data · Not investment advice'))
      assert.ok(!text.some(t=>/Rank|BREADTH|LEADERS|LAGGARDS|Yahoo|https?:|USD/.test(t)&&t!==meta[ticker].unit&&t!==ticker))
      for(const other of Object.keys(meta).filter(t=>t!==ticker)) assert.ok(!text.includes(other))
    }
    text.length=0
    await render({...build({...fixture,price:null,updated_at:null,quarter_pct:Infinity},'3M'),theme:'light'})
    assert.ok(text.includes('Data timestamp unavailable'));assert.ok(text.includes('N/A'))
    assert.ok(!text.some(t=>/NaN|Infinity|undefined/.test(t)))
  } finally {delete global.document;delete global.Path2D}
})
