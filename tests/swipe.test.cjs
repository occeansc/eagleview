const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

function load(file) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => name === 'react' ? { useEffect() {}, useRef: v => ({ current: v }) } : require(name), module, module.exports)
  return module.exports
}
const { classifySwipe } = load('lib/swipe.ts')
const base = { startX: 195, viewportW: 390 }

test('a deliberate horizontal swipe is classified by direction', () => {
  assert.equal(classifySwipe({ ...base, dx: -120, dy: 10, dt: 260 }), 'left')
  assert.equal(classifySwipe({ ...base, dx: 120, dy: -10, dt: 260 }), 'right')
})

test('short quick flicks count, short slow movements do not', () => {
  assert.equal(classifySwipe({ ...base, dx: -44, dy: 2, dt: 70 }), 'left')
  assert.equal(classifySwipe({ ...base, dx: -44, dy: 2, dt: 400 }), null)
  assert.equal(classifySwipe({ ...base, dx: -30, dy: 0, dt: 20 }), null)
})

test('vertical scrolling and diagonal movement never trigger a swipe', () => {
  assert.equal(classifySwipe({ ...base, dx: -90, dy: 160, dt: 300 }), null)
  assert.equal(classifySwipe({ ...base, dx: -100, dy: 70, dt: 300 }), null)
})

test('slow drags, taps and the OS edge-back gesture are ignored', () => {
  assert.equal(classifySwipe({ ...base, dx: -200, dy: 0, dt: 1200 }), null)
  assert.equal(classifySwipe({ ...base, dx: 0, dy: 0, dt: 80 }), null)
  assert.equal(classifySwipe({ startX: 6, viewportW: 390, dx: 140, dy: 0, dt: 200 }), null)
  assert.equal(classifySwipe({ startX: 384, viewportW: 390, dx: -140, dy: 0, dt: 200 }), null)
})

test('garbage input is rejected', () => {
  assert.equal(classifySwipe({ ...base, dx: NaN, dy: 0, dt: 100 }), null)
  assert.equal(classifySwipe({ ...base, dx: -100, dy: 0, dt: 0 }), null)
})

test('threshold boundaries use actual semantic classification', () => {
  for (const [dx,dy,dt,expected] of [[64,0,700,'right'],[63,0,700,null],[36,0,60,'right'],[35,0,60,null],[90,50,300,'right'],[89,50,300,null],[100,0,701,null]])
    assert.equal(classifySwipe({...base,dx,dy,dt}),expected)
})

test('both edges and nonfinite samples stay unclaimed', () => {
  for (const startX of [0,15,375,390]) assert.equal(classifySwipe({...base,startX,dx:-120,dy:0,dt:200}),null)
  for (const field of ['dx','dy','dt','startX','viewportW']) assert.equal(classifySwipe({...base,dx:100,dy:0,dt:200,[field]:Infinity}),null)
})

test('sector view swipes between sectors (bounded, host-provided pager), not into an asset', () => {
  const modal = fs.readFileSync(path.join(__dirname, '..', 'components/HoldingsModal.tsx'), 'utf8')
  assert.match(modal, /useHorizontalSwipe\(sheetRef, \{ onLeft: goNextSector, onRight: goPrevSector \}, navigable\)/)
  assert.match(modal, /const navigable = !!pager && !shareOpen && !selectedTicker/)
  assert.doesNotMatch(modal, /lastViewedRef/)
  assert.match(modal, /el\.animate\(/)
  assert.match(modal, /prefers-reduced-motion: reduce/)
  const grid = fs.readFileSync(path.join(__dirname, '..', 'components/SectorGrid.tsx'), 'utf8')
  const heat = fs.readFileSync(path.join(__dirname, '..', 'app/heatmap/HeatmapClient.tsx'), 'utf8')
  assert.match(grid, /sectorPager\(displayed, selected, setSelected\)/)
  assert.match(heat, /sectorPager\(sorted, active, setActive\)/)
})

test('sectorPager is bounded and hidden when there is nothing to step to', () => {
  const ts = require('typescript')
  const src = fs.readFileSync(path.join(__dirname, '..', 'components/HoldingsModal.tsx'), 'utf8')
  const fn = src.slice(src.indexOf('export function sectorPager'), src.indexOf('const useIsoLayoutEffect'))
  const js = ts.transpileModule(fn.replace('export ', ''), { compilerOptions: { target: 'es2020' } }).outputText
  const sectorPager = new Function(js + '; return sectorPager')()
  const list = [{ id: 1 }, { id: 2 }, { id: 3 }]
  const picked = []
  const mid = sectorPager(list, list[1], s => picked.push(s.id))
  assert.equal(mid.index, 1); assert.equal(mid.total, 3)
  mid.onPrev(); mid.onNext(); assert.deepEqual(picked, [1, 3])
  assert.equal(sectorPager(list, list[0], () => {}).onPrev, undefined)
  assert.equal(sectorPager(list, list[2], () => {}).onNext, undefined)
  assert.equal(sectorPager(list, { id: 9 }, () => {}), undefined)
  assert.equal(sectorPager([list[0]], list[0], () => {}), undefined)
})
