const { test } = require('node:test')
const assert = require('node:assert/strict')
const { load } = require('./load.cjs')
const E = load('lib/earningsDates.ts')

test('today is the New York calendar date, whatever the machine zone', () => {
  assert.equal(E.newYorkToday(new Date('2026-12-21T04:59:00Z')), '2026-12-20')   // 23:59 EST Sunday
  assert.equal(E.newYorkToday(new Date('2026-12-21T05:00:00Z')), '2026-12-21')   // midnight EST
  assert.equal(E.newYorkToday(new Date('2026-07-04T03:59:00Z')), '2026-07-03')   // EDT
  assert.equal(E.newYorkToday(new Date('2026-07-04T04:00:00Z')), '2026-07-04')
})

test('headers say Today and Tomorrow against the New York date, across month, year and leap boundaries', () => {
  assert.equal(E.formatDateHeader('2026-12-21', '2026-12-21'), 'Today')
  assert.equal(E.formatDateHeader('2026-12-22', '2026-12-21'), 'Tomorrow')
  assert.equal(E.formatDateHeader('2027-01-01', '2026-12-31'), 'Tomorrow')
  assert.equal(E.formatDateHeader('2028-02-29', '2028-02-28'), 'Tomorrow')
  assert.equal(E.formatDateHeader('2026-12-23', '2026-12-21'), 'Wednesday')
  assert.equal(E.formatDateHeader('2026-12-20', '2026-12-21'), 'Sunday')           // already past: weekday, not Today
})

test('date text never shifts with the device zone', () => {
  const tz = process.env.TZ
  for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC']) {
    process.env.TZ = zone
    assert.equal(E.formatDateSub('2026-12-21'), 'Dec 21')
    assert.equal(E.formatDateHeader('2026-12-23', '2026-12-21'), 'Wednesday')
  }
  process.env.TZ = tz
})
