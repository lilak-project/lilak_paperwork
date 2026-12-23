/**
 * What a purchase record says about itself. A record of kind 'purchase' sits in the same
 * list as the trip documents (a tab of its own, def.jsx item.tabs); one with no kind is
 * a trip plan, as it was before there were others.
 */
import { parse, addDays, daysBetween } from './dates.js'

export const isPurchase = (r) => r?.kind === 'purchase'
export const isReport = (r) => r?.kind === 'trip_report'
export const isPlan = (r) => (r?.kind || 'trip_plan') === 'trip_plan'
export const isTrip = (r) => isPlan(r) || isReport(r)

const days = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v)))

/** The day it should arrive: bought + lead time. '' when either is not known. */
export const dueOf = (r) => (parse(r?.bought) && days(r.lead) != null ? addDays(r.bought, days(r.lead)) : '')

/** The days it really took, once received. */
export const tookOf = (r) => (parse(r?.bought) && parse(r?.receivedOn) ? daysBetween(r.bought, r.receivedOn) : null)

/** inspected → received → late (its day has passed) → coming. */
export function stateOf(r, today) {
  if (r?.inspected) return 'inspected'
  if (r?.received) return 'received'
  const due = dueOf(r)
  return due && due < today ? 'late' : 'coming'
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
