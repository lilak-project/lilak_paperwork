/**
 * What an activity (in Activities) says about the trip, for the fields of a report
 * still empty: its name → the title, its place → the institution, the trip's days
 * (tripStart–tripEnd, else the event's start–end) → the period. Nothing typed is
 * replaced. Activities has no country, so that stays for the writer.
 */
import { isPlan } from './purchase.js'

const blank = (v) => v == null || (Array.isArray(v) ? !v.length : !String(v).trim())

export function fromActivity(rec, act, place) {
  if (!act) return {}
  const got = {
    title: act.name,
    institution: place?.name,
    start: act.tripStart || act.start,
    end: act.tripEnd || act.end || act.tripStart || act.start,
  }
  return Object.fromEntries(Object.entries(got).filter(([k, v]) => !blank(v) && blank(rec?.[k])))
}

/** A record that nothing has been written into yet (made from an activity, say). */
export const untouched = (rec) => ['title', 'start', 'end', 'institution'].every((k) => blank(rec?.[k]))

/** What a new record would have started with (the item's fill) for the fields still
 *  empty — a document made in Activities skipped the editor's create(). */
export function blanksFrom(rec, filled) {
  return Object.fromEntries(Object.entries(filled || {}).filter(([k, v]) => !blank(v) && blank(rec?.[k])))
}

/** A report with no plan picked: the plan written for the same activity, if one is. */
export function planFor(rec, reports) {
  if (rec?.kind !== 'trip_report' || !blank(rec.plan) || !rec.activity?.id) return ''
  return (reports || []).find((r) => isPlan(r) && r.activity?.id === rec.activity.id)?.id || ''
}
