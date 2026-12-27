// node --test tests/purchase.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isTrip, isPurchase, isShelf, filesIn, shelfOf, paperOf, dueOf, tookOf, stateOf, stageOf, priceText, ticked, dated, webAddress, nameOf, dayOf, untilOf, atOf, picturesOf, unitOf, unitText, moved, byContract, inWon, fromAbroad } from '../src-lilak/purchase.js'

test('whatever is no purchase is a trip, the two kinds from before too', () => {
  for (const r of [{}, { kind: 'trip' }, { kind: 'trip_plan' }, { kind: 'trip_report' }]) assert.ok(isTrip(r) && !isPurchase(r))
  assert.ok(isPurchase({ kind: 'purchase' }) && !isTrip({ kind: 'purchase' }) && !isTrip(null))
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
  assert.equal(stateOf({ ...r, held: 'held' }, '2026-12-07'), 'held')          // put off: never late
  assert.equal(stateOf({ ...r, received: true, held: 'cancelled' }, '2026-12-07'), 'cancelled')
  assert.deepEqual([{}, { stage: 'plan_ok' }, { stage: 'x' }].map(stageOf), ['writing', 'plan_ok', 'writing'])
})

test('one list: the same columns from a trip and from a purchase', () => {
  const row = (r) => [nameOf(r), dayOf(r), untilOf(r), atOf(r)]
  assert.deepEqual(row({ title: 'T', start: '2026-01-02', end: '2026-01-05', country: '일본', institution: 'RIKEN' }), ['T', '2026-01-02', '2026-01-05', '일본 RIKEN'])
  const buy = { kind: 'purchase', goods: 'G', vendor: 'V', bought: '2026-12-01', lead: 5, title: 'x', start: '2020-01-01' }
  assert.deepEqual(row(buy), ['G', '2026-12-01', '2026-12-06', 'V'])
  assert.equal(untilOf({ ...buy, receivedOn: '2026-12-04' }), '2026-12-04')
  assert.deepEqual(row({}), ['', '', '', ''])
  assert.deepEqual(picturesOf({ kind: 'purchase', inspectedPhotos: ['b'], goodsPhotos: ['a'] }), ['a', 'b'])
  assert.deepEqual([...picturesOf({ kind: 'purchase' }), ...picturesOf({ kind: 'trip_report', photos: ['x'] })], [])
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

test('the price of one piece: the total less shipping and other costs, over how many', () => {
  const box = { price: 100000, shipping: 20000, qty: 8, currency: 'KRW' }
  assert.equal(unitOf(box), 10000)
  assert.equal(unitText(box), '₩10,000')
  assert.equal(unitOf({ price: '100', qty: '3', shipping: '', extra: 10 }), 30)
  assert.equal(unitText({ price: 100, qty: 3 }), '₩33')
  assert.equal(unitText({ price: 100, qty: 3, currency: 'USD' }), 'USD 33.33')
  for (const r of [{}, { price: 100 }, { price: 100, qty: 0 }, { qty: 2 }, { price: 10, qty: 1, shipping: 20 }]) assert.equal(unitText(r), '', JSON.stringify(r))
})

test('a file thrown in is put where it belongs, once', () => {
  const r = { kind: 'purchase', docs: [{ id: 'a', name: 'a.JPG' }, { id: 'b', name: 'b.pdf' }], papers: [{ id: 'z' }] }
  assert.deepEqual(picturesOf(r).map((f) => f.id), ['a'])
  assert.deepEqual(moved(r, 'docs', 'papers', 'b'), { docs: [r.docs[0]], papers: [{ id: 'z' }, r.docs[1]] })
  assert.deepEqual(moved(r, 'docs', 'goodsPhotos', 'a'), { docs: [r.docs[1]], goodsPhotos: [r.docs[0]] })
  assert.deepEqual(moved(r, 'docs', 'papers', 'gone'), {})
})

test('a contract: what it shows, and the day it is due', () => {
  for (const r of [{}, { how: 'card' }, { how: '', contract: '' }]) assert.ok(!byContract(r), JSON.stringify(r))
  for (const r of [{ how: 'foreign' }, { how: 'service' }, { contract: '2026-B0000' }]) assert.ok(byContract(r), JSON.stringify(r))
  assert.ok(inWon({ currency: 'EUR' }) && inWon({ paidKrw: 1 }) && !inWon({ currency: 'KRW' }) && !inWon({}))
  assert.ok(fromAbroad({ how: 'foreign' }) && fromAbroad({ dutyUntil: '2027-01-01' }) && !fromAbroad({ how: 'domestic' }))
  assert.equal(dueOf({ contractTo: '2026-04-01' }), '2026-04-01')
  assert.equal(dueOf({ bought: '2026-03-01', lead: 3, contractTo: '2026-04-01' }), '2026-03-04')
})

test('not bought yet: no day, no photo of the goods, no statement', () => {
  const at = (r) => stateOf(r, '2026-12-24')
  assert.equal(at({ goods: 'x', docs: [{ id: 'quote' }] }), 'planned')
  assert.equal(at({ goodsPhotos: [{ id: 'a' }] }), 'coming')      // a photo thrown in, its day not filled yet
  assert.equal(at({ papers: [{ id: 'a' }] }), 'coming')
  assert.equal(at({ received: true }), 'received')
  assert.equal(at({ bought: '2026-12-20' }), 'coming')
})

test('자료 is neither a trip nor a purchase, and is named by its title', () => {
  const r = { kind: 'shelf', title: '매뉴얼' }
  assert.ok(isShelf(r) && !isTrip(r) && !isPurchase(r))
  assert.equal(nameOf(r), '매뉴얼')
})

test('every file of a record as one folder: the folders it came in, two of one name told apart', () => {
  const r = { bundle: 'Set', goods: 'A/B', goodsPhotos: [{ id: 'p', name: 'a.jpg' }], docs: [{ id: 'd', name: 'q.pdf', dir: '완료/서류' }, { id: 'e', name: 'a.jpg' }, {}], kind: 'purchase' }
  assert.deepEqual(filesIn(r).map((e) => [e.f.id, e.field, e.path]), [['p', 'goodsPhotos', 'a.jpg'], ['d', 'docs', '완료/서류/q.pdf'], ['e', 'docs', 'a (2).jpg']])
  assert.equal(filesIn(r, shelfOf(r))[1].path, 'Set/A∕B/완료/서류/q.pdf')
  assert.equal(shelfOf({ kind: 'purchase' }, '?'), '?')
})

test('what a file is, from its name; a person\'s word first', () => {
  const said = { '수의계약사유서_부품.hwp': 'reason', '견적서 업체.pdf': 'quote', 'Q1234567-2.pdf': 'quote', '2026-A0000-표준계약서초안.pdf': 'contract', '검사조서.pdf': 'inspection',
    'INVOICE  PACKING LIST.xls': 'invoice', '거래명세표.pdf': 'statement', '카탈로그 - GET.pdf': 'catalog', '제작사양서.hwp': 'spec', '기계용도 설명서.hwp': 'spec', 'frame.STEP': 'drawing', 'IMG_1.JPG': 'photo', 'mail.txt': 'other',
    ['견적서.pdf'.normalize('NFD')]: 'quote' }
  for (const [name, k] of Object.entries(said)) assert.equal(paperOf({ name }), k, name)
  assert.equal(paperOf({ name: '견적서.pdf', paper: 'other' }), 'other')
})

test('a drawing (image/vnd.dwg) is no photo', () => {
  const r = { kind: 'purchase', docs: [{ id: 'a', name: 'frame.DWG', type: 'image/vnd.dwg' }, { id: 'b', name: 'x.JPG', type: 'image/jpeg' }] }
  assert.deepEqual(picturesOf(r).map((f) => f.id), ['b'])
})
