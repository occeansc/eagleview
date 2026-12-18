// Isolated real-component browser harness. No Next app, secrets or database.
// Usage: node tests/share-browser-harness.cjs <scratch-output-directory>
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
const out = path.resolve(process.argv[2])
fs.mkdirSync(out, { recursive: true })
const sources = ['components/SectorGrid.tsx', 'components/MarketRegime.tsx', 'components/BadgeLegend.tsx', 'app/heatmap/HeatmapClient.tsx', 'components/SectorCard.tsx', 'components/Sparkline.tsx', 'lib/holdingsComparison.ts', 'components/BenchmarkBar.tsx', 'components/BenchmarkShareSheet.tsx', 'components/StoredShareSheet.tsx', 'lib/benchmarkSnapshot.ts', 'components/HoldingsModal.tsx', 'components/SectorShareSheet.tsx', 'lib/sectorSnapshot.ts', 'lib/modalScroll.ts', 'lib/swipe.ts', 'components/TickerModal.tsx', 'components/ShareSheet.tsx', 'components/TickerKeyStats.tsx', 'components/ThemeProvider.tsx', 'components/Icons.tsx', 'lib/watchlist.ts', 'lib/history.ts', 'lib/shareSnapshot.ts', 'lib/types.ts', 'lib/ticker-stats.ts']
let bundle = 'const factories = {}, cache = {};\n'
for (const file of sources) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  bundle += `factories[${JSON.stringify(file)}] = function(require,module,exports){${code}\n};\n`
}
bundle += `
function resolve(name, from) {
  if(name.startsWith('@/')) name = name.slice(2);
  else if(name.startsWith('.')) { const a = from.split('/'); a.pop(); for(const p of name.split('/')) { if(p==='..') a.pop(); else if(p!=='.') a.push(p) } name = a.join('/') }
  return factories[name+'.tsx'] ? name+'.tsx' : factories[name+'.ts'] ? name+'.ts' : name;
}
function req(name, from='') {
  if(name==='@/lib/supabase') return {getSupabaseClient:()=>({from:()=>({select:()=>({eq:(_,id)=>window.holdingsRequest ? window.holdingsRequest(id) : Promise.resolve({data:new URLSearchParams(location.search).has('counts') ? new URLSearchParams(location.search).get('counts').split(',').flatMap((n,k)=>Array.from({length:Number(n)},(_,i)=>({...holding,id:k*10000+i,ticker:'C'+k+'X'+i,...Object.fromEntries(['day','week','month','quarter','half_year','ytd','year','five_year'].map(p=>[p+'_pct',[4,0,-4,null][k]]))}))) : location.search.includes('header')?Array.from({length:33},(_,i)=>({...holding,id:i+1,ticker:'UP'+i})): [holding,{...holding,id:2,ticker:'DOWN',quarter_pct:-12},{...holding,id:3,ticker:'FLAT',quarter_pct:0},...Array.from({length:20},(_,i)=>({...holding,id:4+i,ticker:'FIX'+i,quarter_pct:i===0?null:i%2?-i:i}))].map(h=>({...h,sector_id:id}))})})})})};
  if(name==='next/navigation') return {usePathname:()=> '/', useRouter:()=>({replace:url=>history.replaceState(null,'',url)})};
  if(name==='react') return React;
  if(name==='react-dom') return ReactDOM;
  if(name==='react/jsx-runtime') return {jsx: (t,p,k)=>React.createElement(t,{...p,key:k}), jsxs: (t,p,k)=>React.createElement(t,{...p,key:k}), Fragment:React.Fragment};
  // Only framework transport is adapted; modal/sheet/renderer/providers are real.
  if(name==='next/dynamic') return loader=>{const C=React.lazy(()=>new Promise(resolve=>setTimeout(()=>loader().then(resolve),150))); return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(C,props))};
  const id=resolve(name,from); if(cache[id]) return cache[id].exports;
  const module={exports:{}}; cache[id]=module;
  if(!factories[id]) throw Error('Unknown module '+id);
  factories[id](n=>req(n,id),module,module.exports); return module.exports;
}
window.renderSnapshot = req('lib/shareSnapshot.ts').renderSnapshot;
const holding = {id:1,sector_id:1,ticker:'AAPL',company_name:'Apple Inc. · Browser fixture',price:100,day_pct:1,week_pct:2,month_pct:3,quarter_pct:new URLSearchParams(location.search).has('holdingReturn')?Number(new URLSearchParams(location.search).get('holdingReturn')):4,half_year_pct:5,ytd_pct:6,year_pct:7,five_year_pct:8};
const sector={...holding,breadth_1w:null,breadth_1m:null,breadth_6m:null,breadth_ytd:null,breadth_1y:null,breadth_5y:null,breadth_1d:67,day_rank:2,name:'Technology',stock_count:23,updated_at:'2026-07-22T14:35:00Z',quarter_pct:24.62,half_year_pct:null,five_year_pct:812.4,quarter_rank:2,quarter_rank_change:5,prev_quarter_pct:22.82,breadth_3m:67};
const pulse=['DX-Y.NYB','BTC-USD','EFA','^DJI','^IXIC','^GSPC'].map((ticker,i)=>({...holding,ticker,name:ticker,price:[103.45,102345.67,98.10,44123,20123.4,6123.45][i],updated_at: i===0?null:'2026-07-22T14:35:00Z',day_pct:1+i,week_pct:-2-i,half_year_pct:new URLSearchParams(location.search).has('guideAll')?5:null,five_year_pct:812.4+i}));
window.endSession=()=>{};
function App(){const [open,setOpen]=React.useState(true); const [sectorRows,setSectorRows]=React.useState(pulse.map(b=>({...b,name:({'^GSPC':'S&P 500','^IXIC':'Nasdaq','^DJI':'Dow','EFA':'Intl Dev','BTC-USD':'BTC','DX-Y.NYB':'DXY'})[b.ticker]}))); const [sectorData,setSectorData]=React.useState(sector); const sectorList=new URLSearchParams(location.search).has('guideAll') ? Array.from({length:6},(_,i)=>({...sector,id:200+i,name:['Technology','Energy','Health Care','Utilities','Financials','Industrials'][i],day_pct:20-i,day_rank:i+1,day_rank_change:i===2?5:i===3?-5:0,month_pct:10,quarter_pct:i===4?-10:30,half_year_pct:i>=4?-10:20,ytd_pct:10})) : [sector,{...sector,id:101,name:'Energy',quarter_pct:-3.2,day_pct:9,day_rank:3},{...sector,id:102,name:'Health Care',quarter_pct:6.4,day_pct:5,day_rank:1}].slice(0,new URLSearchParams(location.search).has('sectors')?Number(new URLSearchParams(location.search).get('sectors')):3); window.sectorList=sectorList; window.patchSector=patch=>ReactDOM.flushSync(()=>setSectorData(s=>({...s,...patch}))); window.updateSector=rows=>ReactDOM.flushSync(()=>setSectorRows(rows)); window.changeSector=id=>ReactDOM.flushSync(()=>setSectorData({...sector,id})); window.reopenSector=()=>ReactDOM.flushSync(()=>setOpen(true)); const [pulseRows,setPulseRows]=React.useState(pulse); window.updatePulse=rows=>ReactDOM.flushSync(()=>setPulseRows(rows)); window.pulseFixture=pulse; window.endSession=()=>setOpen(false); return React.createElement(req('components/ThemeProvider.tsx').ThemeProvider,null,open?location.search.includes('grid')?React.createElement(req('components/SectorGrid.tsx').default,{sectors:sectorList,benchmarks:sectorRows,snapshots:{}}):location.search.includes('heatmap')?React.createElement(req('app/heatmap/HeatmapClient.tsx').default,{sectors:sectorList,benchmarks:sectorRows}):location.search.includes('card')?React.createElement(req('components/SectorCard.tsx').default,{sector:sectorData,rank:1,period:'3M',isHot:false,delay:0,scorecard:null,snapshots:[],onClick:()=>{}}):location.search.includes('pulse')?React.createElement(req('components/BenchmarkBar.tsx').default,{benchmarks:pulseRows,period:'3M'}):location.search.includes('sector')?React.createElement(req('components/HoldingsModal.tsx').default,{sector:sectorData,period:'3M',benchmarks:sectorRows,onClose:()=>setOpen(false),pager:req('components/HoldingsModal.tsx').sectorPager(sectorList,sectorData,s=>ReactDOM.flushSync(()=>setSectorData(s)))}):React.createElement(req('components/TickerModal.tsx').default,{holding,sectorName:'Technology',onClose:()=>setOpen(false)}):React.createElement('p',null,'Parent closed'))}
if(location.search.includes('dark')) document.documentElement.classList.add('dark');
ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App));
`
fs.writeFileSync(path.join(out, 'bundle.js'), bundle)
for (const [pkg, name] of [['react', 'react.development.js'], ['react-dom', 'react-dom.development.js']]) fs.copyFileSync(path.join(root, 'node_modules', pkg, 'umd', name), path.join(out, name))
fs.writeFileSync(path.join(out, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="style.css"></head><body><div id="root"></div><script src="react.development.js"></script><script src="react-dom.development.js"></script><script src="bundle.js"></script></body></html>')
console.log('Isolated browser harness generated:', out)
