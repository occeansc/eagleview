const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
const cache={}
function load(file){file=path.resolve(__dirname,'..',file);if(cache[file])return cache[file];const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(n=>n.startsWith('.')?load(path.relative(path.resolve(__dirname,'..'),path.resolve(path.dirname(file),n+'.ts'))):require(n),m,m.exports);return cache[file]=m.exports}
const share=load('lib/shareSnapshot.ts'),sector=load('lib/sectorSnapshot.ts'),history=load('lib/history.ts')
function recorder(){const text=[],gradients=[],translations=[];const target={font:''};const ctx=new Proxy(target,{get:(o,k)=>k==='translate'?(...args)=>translations.push(args):k==='measureText'?s=>({width:s.length*parseFloat(o.font.replace(/^\d+ /,''))*.5}):k==='fillText'?(s,x,y,max)=>text.push({s,x,y,max,font:o.font,color:o.fillStyle,width:s.length*parseFloat(o.font.replace(/^\d+ /,''))*.5}):k==='createLinearGradient'?(...args)=>{gradients.push(args);return {addColorStop(){}}}:k==='createRadialGradient'?()=>({addColorStop(){}}):k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});return {ctx,text,gradients,translations}}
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
 global.Path2D=class{};try{for(const [instant,stamp]of cases){assert.equal(share.formatEasternStamp(new Date(instant)),stamp);const r=recorder();global.document={createElement:()=>({getContext:()=>r.ctx,toBlob:cb=>cb(new Blob())})};const t=Date.parse(instant)/1000;const h={points:[[t-120,100],[t-60,101],[t,102]],timezone:'Asia/Tokyo',range:'1D',price:102,previousClose:100};const before=JSON.stringify(h);await share.renderSnapshot({ticker:'TEST',company:'Fixture',sector:'Fixture',history:h,range:'1D',theme:'light',perf:[],date:new Date(),fallbackPrice:102});assert.equal(JSON.stringify(h),before);assert.ok(r.text.some(t=>t.s===stamp));assert.ok(!r.text.some(t=>t.y<200&&t.s===stamp.split(' at ')[0]));const axis=r.text.filter(t=>t.y===1070);assert.equal(axis.length,3);assert.equal(axis[2].s,new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'}).format(new Date(instant)))}
 const r=recorder();global.document={createElement:()=>({getContext:()=>r.ctx,toBlob:cb=>cb(new Blob())})};await share.renderSnapshot({ticker:'TEST',company:'Fixture',sector:'Fixture',history:null,range:'1D',theme:'dark',perf:[],date:new Date(),fallbackPrice:null});assert.equal(r.text.filter(t=>t.s==='Timestamp unavailable').length,1)
 }finally{delete global.document;delete global.Path2D}
})
test('exchange YTD boundaries remain in Tokyo, not Eastern display time',()=>{
 const times=['2025-12-31T14:00Z','2025-12-31T16:00Z','2026-07-01T06:00Z'].map(s=>Date.parse(s)/1000)
 const result=history.parseYahooChart({chart:{result:[{timestamp:times,indicators:{quote:[{close:[80,100,120]}]},meta:{symbol:'TEST',currency:'USD',exchangeTimezoneName:'Asia/Tokyo'}}]}},'TEST','YTD',240,Date.parse('2026-07-02T12:00Z'))
 assert.equal(result.previousClose,80);assert.equal(result.points[0][0],times[1]);assert.equal(history.computeChange(result).pct,50)
})
test('asset polish actual drawing keeps precision, header bounds and isolated chart dates',async()=>{
 global.Path2D=class{};
 try{for(const [price,baseline,amount] of [[41.72,41,'+$0.72'],[41.72,42.44,'−$0.72'],[0.1234,0.12,'+$0.0034'],[4.123,4,'+$0.12'],[41.72,41.72,'$0.00'],[12345.67,12344.95,'+$0.72']]){
 const r=recorder();global.document={createElement:()=>({getContext:()=>r.ctx,toBlob:cb=>cb(new Blob())})};
 const t=Date.parse('2026-07-22T14:35:00Z')/1000;
 await share.renderSnapshot({ticker:'LONGTICKER'.repeat(12),company:'Very long company name '.repeat(12),sector:'Very long sector name '.repeat(12),history:{points:[[t-120,baseline],[t-60,price*1.01],[t,price]],price,previousClose:baseline,range:'1D',timezone:'Asia/Tokyo'},range:'1D',theme:'light',perf:[],fallbackPrice:null,date:new Date()});
 assert.equal(r.translations[0][0],962);assert.ok(r.translations[0][1]>72&&r.translations[0][1]<100);
 assert.ok(r.text.some(t=>t.s.startsWith(amount+'  ·')),amount);
 const header=r.text.filter(t=>t.y===104);assert.equal(header.length,2);assert.ok(header[0].x+header[0].width<header[1].x);assert.ok(header[1].x+header[1].width<=938);
 const headline=r.text.find(t=>t.y>232&&t.y<340&&/^\d/.test(t.s));assert.ok(headline);assert.match(headline.font,/132px/);
 assert.ok(r.text.filter(t=>/^(High|Low) /.test(t.s)).every(t=>t.y>476&&t.y<1024));
 assert.equal(r.text.filter(t=>t.y===1070).length,3);assert.ok(r.text.some(t=>t.y===1308&&t.s==='Jul 22, 2026 at 10:35 AM EDT'));
 assert.ok(!r.text.some(t=>/High close|Low close|EAGLEVIEW|https:/.test(t.s)));
 }}finally{delete global.document;delete global.Path2D}
})
test('empty asset history preserves unavailable source time without crashing',async()=>{
 const r=recorder();global.Path2D=class{};global.document={createElement:()=>({getContext:()=>r.ctx,toBlob:cb=>cb(new Blob())})};
 try{await share.renderSnapshot({ticker:'EMPTY',company:'Empty',sector:'Test',history:{points:[],price:null,range:'1D'},range:'1D',theme:'dark',perf:[],fallbackPrice:null,date:new Date()});assert.ok(r.text.some(t=>t.s==='Timestamp unavailable'&&t.y===1308));assert.ok(r.text.some(t=>t.s==='Price chart unavailable'));}finally{delete global.document;delete global.Path2D}
})

test('hierarchy actual drawing: raw-price precision, full grouped hero fit, company and currency',async()=>{
 global.Path2D=class{};
 try{for(const price of [3.72,0.1234,6669.83,0.99999,1,999999999999999.9,Number.MAX_VALUE])for(const theme of ['light','dark']){
 const r=recorder();global.document={createElement:()=>({getContext:()=>r.ctx,toBlob:cb=>cb(new Blob())})};
 const t=Date.parse('2026-07-22T14:35Z')/1000, company=price===6669.83?'Intel Corporation': 'International diversified investment company group name!';
 const values=[price*1.01,price*0.98,price].map(v=>Number.isFinite(v)?v:price);
 await share.renderSnapshot({ticker:'LONGTICKER'.repeat(12),company,sector:'Technology',range:'1D',theme,perf:[],fallbackPrice:null,date:new Date(),history:{range:'1D',price,previousClose:price,points:values.map((v,i)=>[t-120+i*60,v])}});
 const digits=price>=1?2:4, expected=price.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits});
 const hero=r.text.find(t=>t.s===expected&&t.y>230&&t.y<340);assert.ok(hero,expected);assert.ok(hero.x+hero.width<=1008.01,JSON.stringify(hero));
 const sign=r.text.find(t=>t.s==='$');assert.ok(sign);const size=parseFloat(hero.font.split(' ')[1]);assert.equal(parseFloat(sign.font.split(' ')[1]),size/2);assert.ok(sign.x+sign.width<hero.x);assert.equal(sign.color,(theme==='dark'?share.DARK:share.LIGHT).muted);
 const co=r.text.find(t=>t.y===204);assert.match(co.font,/^600 /);assert.ok(parseFloat(co.font.split(' ')[1])<=44);assert.match(co.color,/,0.74\)$/);
 for(const [i,label]of [[0,'High'],[1,'Low']]){const v=values[i],d=v>=1?2:4;assert.ok(r.text.some(t=>t.s===label+' $'+v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d})));}
 assert.ok(r.text.some(t=>t.s.startsWith('$'+(price>=1?'0.00':'0.0000')+'  ·')));
 }
 for(const price of [null,0,-1,NaN,Infinity]){const r=recorder();global.document={createElement:()=>({getContext:()=>r.ctx,toBlob:cb=>cb(new Blob())})};await share.renderSnapshot({ticker:'TEST',company:'Short',sector:'Test',range:'1D',theme:'light',perf:[],fallbackPrice:price,history:null,date:new Date()});assert.ok(r.text.some(t=>t.s==='—'));assert.ok(!r.text.some(t=>t.s==='$'));}
 }finally{delete global.document;delete global.Path2D}
})
