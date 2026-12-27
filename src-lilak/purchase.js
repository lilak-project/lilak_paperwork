/**
 * What a purchase record says about itself, and what the one list shows of a trip or a
 * purchase alike. Whatever is no purchase (nor a shelf of files) is a trip: one record, from which both its plan and its
 * report are made (kind 'trip'; 'trip_plan', 'trip_report' and none are from when they were two).
 */
import { parse, addDays, daysBetween } from './dates.js'

export const isPurchase = (r) => r?.kind === 'purchase'
/** 자료: files that belong to no purchase (a manual, the office's empty forms). */
export const isShelf = (r) => r?.kind === 'shelf'
export const isTrip = (r) => !!r && !isPurchase(r) && !isShelf(r)

const days = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v)))

/** The day it should arrive: bought + lead time, else the day its contract ends. '' when neither is known. */
export const dueOf = (r) => (parse(r?.bought) && days(r.lead) != null ? addDays(r.bought, days(r.lead)) : parse(r?.contractTo) ? r.contractTo : '')

/** How it was bought: by card (or not said: a small one), or by a contract — domestic, foreign, a service. */
export const HOWS = ['card', 'domestic', 'foreign', 'service']
const filled = (v) => v !== '' && v != null
export const byContract = (r) => HOWS.indexOf(r?.how) > 0 || ['contract', 'contractFrom', 'contractTo'].some((k) => filled(r?.[k]))
/** What only a purchase from abroad has: the won paid for another currency, the end of the customs watch. */
export const inWon = (r) => filled(r?.paidKrw) || (!!r?.currency && r.currency !== 'KRW')
export const fromAbroad = (r) => r?.how === 'foreign' || !!r?.dutyFree || ['dutyUntil', 'incoterms', 'origin'].some((k) => filled(r?.[k]))

/** The days it really took, once received. */
export const tookOf = (r) => (parse(r?.bought) && parse(r?.receivedOn) ? daysBetween(r.bought, r.receivedOn) : null)

/** Not bought yet: no day, and none of what comes with buying (a photo of the goods, a statement). */
const notYet = (r) => !r?.bought && !['goodsPhotos', 'papers'].some((k) => listOf(r?.[k]).length)

/** What a person says of one that is not under way, over all else: put off, or called off. */
export const HELDS = ['held', 'cancelled']
/** held, cancelled → inspected → received → planned (not bought yet) → late (its day has passed) → coming. */
export function stateOf(r, today) {
  if (r?.held) return r.held === 'cancelled' ? 'cancelled' : 'held'
  if (r?.inspected) return 'inspected'
  if (r?.received) return 'received'
  if (notYet(r)) return 'planned'
  const due = dueOf(r)
  return due && due < today ? 'late' : 'coming'
}

/** How far a trip has got, from its plan to its report, as its writer says; not said: the plan is being written. */
export const STAGES = ['plan_sent', 'plan_ok', 'away', 'report_writing', 'report_sent', 'done']
export const stageOf = (r) => (STAGES.includes(r?.stage) ? r.stage : 'writing')

/** The list's columns: a purchase stands from the day it was bought to the day it came (or should). */
export const nameOf = (r) => (isPurchase(r) ? r.goods || r.vendor : r?.title) || ''
export const dayOf = (r) => (isPurchase(r) ? r.bought : r?.start) || ''
export const untilOf = (r) => (isPurchase(r) ? r.receivedOn || dueOf(r) : r?.end) || ''
export const atOf = (r) => (isPurchase(r) ? r.vendor || '' : [r?.country, r?.institution].filter(Boolean).join(' '))

const listOf = (l) => (Array.isArray(l) ? l : [])
export const isImage = (f) => /^image\/(jpeg|png|gif|webp|hei[cf])$/.test(f?.type || '') || /\.(jpe?g|png)$/i.test(f?.name || '')
/** A purchase's photos, the goods first, then those among the files not sorted yet. */
export const picturesOf = (r) => (isPurchase(r) ? [...listOf(r.goodsPhotos), ...listOf(r.inspectedPhotos), ...listOf(r.docs).filter(isImage)] : [])
/** One file taken from a list to the end of another: what to patch. */
export const moved = (r, from, to, id) => {
  const f = listOf(r[from]).find((x) => x.id === id)
  return f ? { [from]: listOf(r[from]).filter((x) => x.id !== id), [to]: [...listOf(r[to]), f] } : {}
}

const amount = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v))
/** What one piece cost: the total paid less shipping and other costs, over how many. null when not known. */
export function unitOf(r) {
  const [price, qty] = [amount(r?.price), amount(r?.qty)]
  if (price == null || !(qty > 0)) return null
  const goods = price - (amount(r.shipping) || 0) - (amount(r.extra) || 0)
  return goods < 0 ? null : goods / qty
}
/** The same as words: whole won, two decimals of the others. */
export function unitText(r) {
  const n = unitOf(r)
  return n == null ? '' : priceText({ price: !r.currency || r.currency === 'KRW' ? Math.round(n) : n, currency: r.currency })
}

/** 13266000 → ₩13,266,000 · 27600.5, EUR → EUR 27,600.5 */
export function priceText(r) {
  if (r?.price === '' || r?.price == null || !Number.isFinite(Number(r.price))) return ''
  const n = Number(r.price).toLocaleString('en-US', { maximumFractionDigits: 2 })
  return !r.currency || r.currency === 'KRW' ? `₩${n}` : `${r.currency} ${n}`
}

/** A tick and its day kept together: a day given ticks it, unticking takes the day away. */
export const ticked = (k, on) => (on ? { [k]: true } : { [k]: false, [`${k}On`]: '' })
export const dated = (k, day) => (day ? { [k]: true, [`${k}On`]: day } : { [`${k}On`]: '' })

/** Only a web address is made a link (never javascript: and the like). */
export const webAddress = (v) => (/^https?:\/\/\S+$/i.test(String(v || '').trim()) ? String(v).trim() : '')

// ── every file of a record, as one folder ─────────────────────────────────────
const FILE_FIELDS = ['goodsPhotos', 'papers', 'inspectedPhotos', 'inspectedPapers', 'docs', 'photos']
/** What a file is, from its name (or as told: f.paper). The first that fits wins, so the narrow ones come first. */
export const PAPERS = [
  ['reason', /사유서|sole.?(source|provider)|단독공급/i],
  ['inspection', /검사|검수|완료계|inspection/i],
  ['quote', /견적|quot|cotation|^Q\d{5}/i],
  ['contract', /계약서|발주서|contract|^CP-/i],
  ['invoice', /invoice|송장|packing|관세|통관|customs|\bAWB\b/i],
  ['statement', /명세|영수증|receipt/i],
  ['catalog', /카탈로그|catalog/i],
  ['spec', /사양|규격|지시서|용도\s?설명|specification|data.?sheet|guide|평가|제안서/i],
  ['drawing', /도면|\.(step|stp|dwg|dxf|f3d|stl|iges|igs)$/i],
  ['photo', /\.(jpe?g|png|hei[cf]|gif|webp)$/i],
]
export const paperOf = (f) => f?.paper || PAPERS.find(([, re]) => re.test(String(f?.name || '').normalize('NFC')))?.[0] || 'other'
const clean = (s) => String(s || '').replaceAll('/', '∕').trim()

/** How many of anything a form lists; the rest are behind a button. */
export const MANY = 10

/** { id, f, field, rec, path, name, size, mtime } of every file of a record. `path`: the folder it came in with
 *  (f.dir), then its name; two of one name in one folder get a number; `flat`: no folders. `f.made`: the file's own date, else the day it was put in. */
export function filesIn(rec, top = '', flat = false) {
  const had = new Map()
  return FILE_FIELDS.flatMap((field) => listOf(rec?.[field]).filter((f) => f?.id).map((f) => {
    const at = [top, !flat && f.dir, clean(f.name)].filter(Boolean).join('/')
    const n = had.get(at) || 0
    had.set(at, n + 1)
    const path = n ? at.replace(/(\.[^./]*)?$/, (ext) => ` (${n + 1})${ext}`) : at
    return { id: f.id, f, field, rec, path, name: path.split('/').pop(), size: f.size, mtime: Date.parse(f.made || f.at) / 1000 || 0 }
  }))
}
/** The folder a record's files stand in, among all of them: its bundle, then its own name. */
export const shelfOf = (r, unnamed) => [clean(r.bundle), clean(nameOf(r)) || unnamed].filter(Boolean).join('/')
