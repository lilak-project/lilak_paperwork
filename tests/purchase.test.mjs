// node --test tests/purchase.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isPlan, isTrip, isPurchase, dueOf, tookOf, stateOf, priceText, ticked, dated, webAddress } from '../src-lilak/purchase.js'
import { planFor } from '../src-lilak/activity.js'

test('a record with no kind is a plan; a purchase is no trip', () => {
  assert.ok(isPlan({}) && isTrip({ kind: 'trip_report' }) && isPurchase({ kind: 'purchase' }))
  assert.ok(!isPlan({ kind: 'purchase' }) && !isTrip({ kind: 'purchase' }))
})

test('the day it is due, and the days it took', () => {
  assert.equal(dueOf({ bought: '2026-12-28', lead: 7 }), '2027-01-04')
  assert.equal(dueOf({ bought: '2026-12-28', lead: 0 }), '2026-12-28')
  for (const r of [{}, { bought: '2026-12-28' }, { bought: '2026-12-28', lead: '' }, { lead: 3 }, { bought: '2026-12-28', lead: 'x' }]) assert.equal(dueOf(r), '')
  assert.equal(tookOf({ bought: '2026-12-28', receivedOn: '2027-01-02' }), 5)
  assert.equal(tookOf({ bought: '2026-12-28' }), null)
})

test('its state: late only once its day has passed and it is not here', () => {
  const r = { bought: '2026-12-01', lead: 5 }
  assert.equal(stateOf(r, '2026-12-06'), 'coming')
  assert.equal(stateOf(r, '2026-12-07'), 'late')
  assert.equal(stateOf({ ...r, received: true }, '2026-12-07'), 'received')
  assert.equal(stateOf({ ...r, received: true, inspected: true }, '2026-12-07'), 'inspected')
  assert.equal(stateOf({ bought: '2020-01-01' }, '2026-12-07'), 'coming')
})

test('a tick and its day stay together', () => {
  assert.deepEqual(ticked('inspected', true), { inspected: true })
  assert.deepEqual(ticked('inspected', false), { inspected: false, inspectedOn: '' })
  assert.deepEqual(dated('received', '2026-12-23'), { received: true, receivedOn: '2026-12-23' })
  assert.deepEqual(dated('received', ''), { receivedOn: '' })
})

test('price and address', () => {
  assert.equal(priceText({ price: 1234567 }), '₩1,234,567')
  assert.equal(priceText({ price: '27.5', currency: 'USD' }), 'USD 27.5')
  assert.equal(priceText({ price: 0 }), '₩0')
  assert.equal(priceText({ price: '' }), '')
  assert.equal(webAddress('https://a.kr/x'), 'https://a.kr/x')
  assert.equal(webAddress('javascript:alert(1)') + webAddress('네이버페이'), '')
})

test('a trip report never takes a purchase for its plan', () => {
  const rec = { kind: 'trip_report', activity: { id: 'a' } }
  assert.equal(planFor(rec, [{ id: 'b', kind: 'purchase', activity: { id: 'a' } }, { id: 'p', activity: { id: 'a' } }]), 'p')
})
