// node --test tests/activity.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromActivity, untouched, blanksFrom, planOf } from '../src-lilak/activity.js'

const act = { name: 'RIKEN PAC', start: '2026-12-08', end: '2026-12-10', tripStart: '2026-12-07', tripEnd: '2026-12-11' }

test('empty fields take the activity, the trip days first', () => {
  assert.deepEqual(fromActivity({}, act, { name: 'RIKEN' }),
    { title: 'RIKEN PAC', institution: 'RIKEN', start: '2026-12-07', end: '2026-12-11' })
})

test('what is written stays', () => {
  assert.deepEqual(fromActivity({ title: '내 제목', start: '2026-12-06' }, act, null), { end: '2026-12-11' })
})

test('no trip days: the event days; no activity: nothing', () => {
  assert.deepEqual(fromActivity({}, { name: 'x', start: '2026-01-02' }, null), { title: 'x', start: '2026-01-02', end: '2026-01-02' })
  assert.deepEqual(fromActivity({}, null, null), {})
  assert.ok(untouched({ title: ' ', start: '' }) && !untouched({ title: 'a' }))
})

test('a document made elsewhere takes the fill for its empty fields only', () => {
  assert.deepEqual(blanksFrom({ traveller: '', position: '연구원' }, { traveller: '홍길동', position: '선임연구원', kind: 'trip_plan' }),
    { traveller: '홍길동', kind: 'trip_plan' })
})

test('the plan a trip still has as a record of its own', () => {
  const plan = { id: 'p', kind: 'trip_plan', activity: { id: 'a' } }
  const all = [{ id: 'b', kind: 'purchase', activity: { id: 'a' } }, { id: 'r', kind: 'trip_report', activity: { id: 'a' } }, plan]
  assert.equal(planOf({ id: 'r', kind: 'trip_report', activity: { id: 'a' } }, all), plan)
  assert.equal(planOf({ id: 't', kind: 'trip', plan: 'p' }, all), plan)
  assert.equal(planOf(plan, all), null)                                  // the plan itself
  assert.equal(planOf({ id: 't', kind: 'trip' }, all), null)             // nothing ties them
  assert.equal(planOf({ id: 'b', kind: 'purchase', activity: { id: 'a' } }, all), null)
})
