/**
 * What an activity (in Activities) says about the trip, for the fields of a report
 * still empty: its name → the title, its place → the institution, the trip's days
 * (tripStart–tripEnd, else the event's start–end) → the period. Nothing typed is
 * replaced. Activities has no country, so that stays for the writer.
 */
import { isTrip } from './purchase.js'

export const blank = (v) => v == null || (Array.isArray(v) ? !v.length : !String(v).trim())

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

/** The plan of this trip kept as a record of its own, from when a plan and a report were two: the one the
 *  report was filled from, or the one of the same activity. null for a plan, and when there is none. */
export function planOf(rec, reports) {
  if (!isTrip(rec) || isOldPlan(rec)) return null
  return (reports || []).find((r) => r.id !== rec.id && isOldPlan(r)
    && (r.id === rec.plan || (!!rec.activity?.id && r.activity?.id === rec.activity.id))) || null
}
const isOldPlan = (r) => isTrip(r) && (r.kind || 'trip_plan') === 'trip_plan'
