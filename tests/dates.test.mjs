// node --test tests/dates.test.mjs — entries whose dates do not run on
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brokenDates } from '../src-lilak/dates.js'

test('dates that run on are fine, gaps and overlaps are not', () => {
  const ok = [{ from: '2026-11-19' }, { from: '2026-11-20', to: '2026-11-25' }, { from: '2026-11-26', to: '2026-11-27' }]
  assert.deepEqual([...brokenDates(ok)], [])
  assert.deepEqual([...brokenDates([{ from: '2026-11-19' }, { from: '2026-11-19' }])], [], 'same day twice is fine')
  assert.deepEqual([...brokenDates([{ from: '2026-11-19' }, { from: '2026-11-22' }])], [1], 'a gap')
  assert.deepEqual([...brokenDates([{ from: '2026-11-20', to: '2026-11-25' }, { from: '2026-11-23' }])], [1], 'an overlap')
  assert.deepEqual([...brokenDates([{ from: '2026-11-20', to: '2026-11-18' }])], [0], 'ends before it starts')
  assert.deepEqual([...brokenDates([{ from: '' }, { from: '2026-11-20' }])], [], 'blank dates say nothing')
})
