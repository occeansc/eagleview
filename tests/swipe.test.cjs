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
