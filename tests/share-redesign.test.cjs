const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
const cache={}
function load(file){file=path.resolve(__dirname,'..',file);if(cache[file])return cache[file];const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(n=>n.startsWith('.')?load(path.relative(path.resolve(__dirname,'..'),path.resolve(path.dirname(file),n+'.ts'))):require(n),m,m.exports);return cache[file]=m.exports}
const share=load('lib/shareSnapshot.ts'),sector=load('lib/sectorSnapshot.ts'),history=load('lib/history.ts')
function recorder(){const text=[],gradients=[];const target={font:''};const ctx=new Proxy(target,{get:(o,k)=>k==='measureText'?s=>({width:s.length*parseFloat(o.font.replace(/^\d+ /,''))*.5}):k==='fillText'?(s,x,y,max)=>text.push({s,x,y,max}):k==='createLinearGradient'?(...args)=>{gradients.push(args);return {addColorStop(){}}}:k==='createRadialGradient'?()=>({addColorStop(){}}):k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});return {ctx,text,gradients}}
test('real signed bar geometry is linear with no minimum-height invention, even extreme ratios',()=>{
 for(const values of [[1,4,-2,0,10000,null,200,-10000],[1e308,-1e308,1,0,null,2,3,4],Array(8).fill(null)]){
 const r=recorder();sector.drawBars(r.ctx,share.LIGHT,'#123456',values.map((value,i)=>({value,label:sector.SECTOR_PERIODS[i],selected:i===0})),{x:72,y:420,w:936,h:496},true)
 const numeric=values.filter(v=>v!==null), heights=r.gradients.map(g=>Math.abs(g[3]-g[1]));const mag=Math.max(1,...numeric.map(Math.abs));const span=Math.max(0,...numeric.map(v=>v/mag))-Math.min(0,...numeric.map(v=>v/mag))||1
 numeric.forEach((v,i)=>assert.ok(Math.abs(heights[i]-Math.abs(v/mag)/span*278)<1e-8))
 for(const t of r.text.filter(t=>/%|N\/A/.test(t.s)))assert.ok(t.y>420&&t.y<820,JSON.stringify(t))
 assert.equal(r.text.filter(t=>/%|N\/A/.test(t.s)).length,8)
 }
})
test('Eastern display covers both DST transitions and midnight, independent of exchange',async()=>{
 const cases=[['2026-03-08T06:59:00Z','Mar 8, 2026 at 1:59 AM EST'],['2026-03-08T07:00:00Z','Mar 8, 2026 at 3:00 AM EDT'],['2026-11-01T05:59:00Z','Nov 1, 2026 at 1:59 AM EDT'],['2026-11-01T06:00:00Z','Nov 1, 2026 at 1:00 AM EST'],['2026-12-08T03:30:00Z','Dec 7, 2026 at 10:30 PM EST']]
 global.Path2D=class{};try{for(const [instant,stamp]of cases){assert.equal(share.formatEasternStamp(new Date(instant)),stamp);const r=recorder();global.document={createElement:()=>({getContext:()=>r.ctx,toBlob:cb=>cb(new Blob())})};const t=Date.parse(instant)/1000;const h={points:[[t-120,100],[t-60,101],[t,102]],timezone:'Asia/Tokyo',range:'1D',price:102,previousClose:100};const before=JSON.stringify(h);await share.renderSnapshot({ticker:'TEST',company:'Fixture',sector:'Fixture',history:h,range:'1D',theme:'light',perf:[],date:new Date(),fallbackPrice:102});assert.equal(JSON.stringify(h),before);assert.ok(r.text.some(t=>t.s===stamp));assert.ok(r.text.some(t=>t.y===112&&t.s===stamp.split(' at ')[0]));const axis=r.text.filter(t=>t.y===1084);assert.equal(axis.length,3);assert.equal(axis[2].s,new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'}).format(new Date(instant)))}
 const r=recorder();global.document={createElement:()=>({getContext:()=>r.ctx,toBlob:cb=>cb(new Blob())})};await share.renderSnapshot({ticker:'TEST',company:'Fixture',sector:'Fixture',history:null,range:'1D',theme:'dark',perf:[],date:new Date(),fallbackPrice:null});assert.equal(r.text.filter(t=>t.s==='Timestamp unavailable').length,2)
 }finally{delete global.document;delete global.Path2D}
})
test('exchange YTD boundaries remain in Tokyo, not Eastern display time',()=>{
 const times=['2025-12-31T14:00Z','2025-12-31T16:00Z','2026-07-01T06:00Z'].map(s=>Date.parse(s)/1000)
 const result=history.parseYahooChart({chart:{result:[{timestamp:times,indicators:{quote:[{close:[80,100,120]}]},meta:{symbol:'TEST',currency:'USD',exchangeTimezoneName:'Asia/Tokyo'}}]}},'TEST','YTD',240,Date.parse('2026-07-02T12:00Z'))
 assert.equal(result.previousClose,80);assert.equal(result.points[0][0],times[1]);assert.equal(history.computeChange(result).pct,50)
})
