/** Dates as the forms type them (YYYY-MM-DD), at noon so no time zone moves the day. */
const pad = (n) => String(n).padStart(2, '0')
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const parse = (s) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? new Date(`${s.slice(0, 10)}T12:00:00`) : null)
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d) }
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000)

/** Where the entries' dates do not run on: an entry that starts before the one above
 *  ended, or more than a day after it, or ends before it starts. Same-day entries are fine. */
export function brokenDates(rows) {
  const bad = new Set()
  let prev = null
  rows.forEach((r, i) => {
    if (!parse(r.from)) return
    if (parse(r.to) && daysBetween(r.from, r.to) < 0) bad.add(i)
    if (prev) {
      const gap = daysBetween(prev.end, r.from)
      if (gap < 0 || gap > 1) bad.add(i)
    }
    prev = { end: parse(r.to) ? r.to : r.from }
  })
  return bad
}

