import './strings.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { tr } from 'lilak-ui/i18n.jsx'
import Select from 'lilak-ui/components/Select.jsx'
import Lightbox from 'lilak-ui/components/Lightbox.jsx'
import { PORTAL_BASE, authHeaders, uploadUrl, uploadFile, typeOf, remoteDoc } from 'racklist'
import { fromActivity, untouched, blanksFrom, planFor } from './activity.js'
import { parse, addDays, daysBetween, brokenDates } from './dates.js'
import { isPlan, isTrip, webAddress } from './purchase.js'

/**
 * The editors a report needs beyond the kit's fields: the two schedule tables, the
 * photos, filling a report from its plan, this year's earlier trips, and the button
 * that makes the document. What the document SAYS (date words, nights, numbering) is
 * the backend's (backend/values.py); here only what is typed and picked.
 */

const DOW = '일월화수목금토'
export const dayWord = (s) => { const d = parse(s); return d ? `${d.getMonth() + 1}/${d.getDate()}(${DOW[d.getDay()]})` : '' }
export const NOTES = ['대중교통 및 항공', '대중교통', '항공', '렌트카', '항공 및 렌트카', '출장 이후 휴가']
export const NATURES = ['연구·조사', '연구', '연구, 학회', '실험 참여', '학회']

/** Each row's 숙박 as the document will say it when nothing is typed (values.py nights). */
export function autoNights(rows) {
  return rows.map((r, i) => {
    const next = rows.slice(i + 1).find((x) => parse(x.from))?.from
    return parse(r.from) && next && daysBetween(r.from, next) > 0 ? `${daysBetween(r.from, next)}일` : '-'
  })
}

/** A text box as tall as what is in it. `oneLine`: wraps, but Enter adds no line
 *  (the document's cell is one paragraph). */
export function AutoText({ value, onChange, oneLine, className = '', ...rest }) {
  const ref = useRef(null)
  const fit = () => {
    const t = ref.current
    if (!t) return
    t.style.height = 'auto'
    t.style.height = `${t.scrollHeight + 2}px`
  }
  useLayoutEffect(fit, [value])
  // the pane narrows or widens: the words wrap anew, so the height follows
  useLayoutEffect(() => {
    const ro = new ResizeObserver(fit)
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return (
    <textarea ref={ref} rows={1} className={`rl-in rp-auto ${className}`} value={value || ''} {...rest}
      onChange={(e) => onChange(oneLine ? e.target.value.replace(/\n/g, ' ') : e.target.value)}
      onKeyDown={oneLine ? (e) => { if (e.key === 'Enter') e.preventDefault() } : undefined} />
  )
}

/** A list of one-line entries (출장 목적), each as tall as its words. */
export function TextRows({ value, onChange, field }) {
  const rows = Array.isArray(value) ? value : []
  return (
    <div className="rl-rows rp-textrows">
      {rows.map((v, i) => (
        <div key={i} className="rl-rrow">
          <AutoText oneLine value={v} placeholder={field.placeholder}
            onChange={(t) => onChange(rows.map((x, j) => (j === i ? t : x)))} />
          <button type="button" className="rl-btn rp-x" title={tr('rp_remove_row')} onClick={() => onChange(rows.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="rl-btn" onClick={() => onChange([...rows, ''])}>{`+ ${field.label || ''}`}</button>
    </div>
  )
}

/** Free text, with what earlier reports said in the same field to pick from as you type. */
export function Suggest({ value, onChange, field, ctx }) {
  const said = [...new Set((ctx.doc?.reports || []).map((r) => String(r[field.k] || '').trim()).filter(Boolean))].sort()
  return (
    <>
      <input className="rl-in" style={{ width: '100%', maxWidth: field.width }} list={`rp-said-${field.k}`} value={value || ''}
        placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
      <datalist id={`rp-said-${field.k}`}>{said.map((o) => <option key={o} value={o} />)}</datalist>
    </>
  )
}

// ── one cell of a schedule row ───────────────────────────────────────────────
function Cell({ col, value, row, onChange, auto }) {
  const st = { width: '100%' }
  if (col.type === 'date') return <input type="date" className="rl-in" style={st} value={value || ''} onChange={(e) => onChange(e.target.value)} />
  if (col.type === 'time') {
    return <input type="time" className="rl-in" style={st} value={value || col.dflt || ''} onChange={(e) => onChange(e.target.value)} />
  }
  if (col.type === 'lines') return <AutoText style={st} value={value} placeholder={col.placeholder} onChange={onChange} />
  if (col.wide) return <AutoText oneLine style={st} value={value} placeholder={col.placeholder || col.label} onChange={onChange} />
  if (col.type === 'choice') {
    // a pick of the usual words, or anything typed
    return (
      <span className="rp-choice" style={st}>
        <input className="rl-in" list={`rp-${col.k}`} value={value || ''} placeholder={col.placeholder} onChange={(e) => onChange(e.target.value)} />
        <datalist id={`rp-${col.k}`}>{(col.options || []).map((o) => <option key={o} value={o} />)}</datalist>
      </span>
    )
  }
  return <input className="rl-in" style={st} value={value || ''} placeholder={auto ?? col.placeholder}
    onChange={(e) => onChange(e.target.value)} title={auto ? tr('rp_auto_hint', auto) : undefined} />
}

let seq = 0
/** A schedule, one block per day or run of days, as wide as the editor: a head with the
 *  entry's number and its moves, then the cols line by line (`row`), each cell under its
 *  own label; a `wide` one takes its whole line. Every list of entries in a document is
 *  drawn this way. A move slides the two entries past each other; an entry whose dates
 *  do not follow the one above is red. */
export function ScheduleRows({ value, onChange, cols, autos }) {
  const rows = Array.isArray(value) ? value : []
  // a key per entry that moves with it, so a move moves the boxes, not their words
  const keys = useRef([])
  if (keys.current.length !== rows.length) keys.current = rows.map(() => ++seq)
  const box = useRef(new Map())
  const before = useRef(null)
  const moved = useRef([])
  const put = (i, k, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const move = (i, d) => {
    before.current = new Map([...box.current].map(([k, el]) => [k, el.getBoundingClientRect().top]))
    const ks = [...keys.current];[ks[i], ks[i + d]] = [ks[i + d], ks[i]]
    keys.current = ks
    moved.current = [ks[i], ks[i + d]]
    const n = [...rows];[n[i], n[i + d]] = [n[i + d], n[i]]
    onChange(n)
  }
  const drop = (i) => { keys.current = keys.current.filter((_, j) => j !== i); onChange(rows.filter((_, j) => j !== i)) }
  // FLIP: each box starts where it was and slides to where it is now
  useLayoutEffect(() => {
    const was = before.current
    if (!was) return
    before.current = null
    for (const [k, el] of box.current) {
      const dy = (was.get(k) ?? 0) - el.getBoundingClientRect().top
      if (!dy) continue
      el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 280, easing: 'ease-in-out' })
      if (moved.current.includes(k)) el.animate([{ backgroundColor: getComputedStyle(el).getPropertyValue('--rk-cite') || '#dbeafe' }, { backgroundColor: 'transparent' }], { duration: 900 })
    }
  })
  const auto = autos?.(rows)
  const bad = cols.some((c) => c.k === 'from') ? brokenDates(rows) : new Set()
  const lines = [...new Set(cols.map((c) => c.row || 0))].map((n) => cols.filter((c) => (c.row || 0) === n))
  return (
    <div className="rp-sched">
      {rows.map((r, i) => (
        <div key={keys.current[i]} ref={(el) => (el ? box.current.set(keys.current[i], el) : box.current.delete(keys.current[i]))}
          className={`rp-entry${bad.has(i) ? ' rp-bad' : ''}`}>
          <div className="rp-head">
            <b>{tr('rp_entry', i + 1)}</b>
            <button type="button" className="rl-btn" disabled={i === 0} title={tr('rp_up')} onClick={() => move(i, -1)}>↑</button>
            <button type="button" className="rl-btn" disabled={i === rows.length - 1} title={tr('rp_down')} onClick={() => move(i, 1)}>↓</button>
            <button type="button" className="rl-btn rp-x" title={tr('rp_remove_row')} onClick={() => drop(i)}>×</button>
            {bad.has(i) && <span className="rp-why">{tr('rp_dates_broken')}</span>}
          </div>
          {lines.map((line, n) => (
            <div key={n} className="rp-line">
              {line.map((c) => (
                <label key={c.k} className="rp-cell" style={{ flex: c.wide ? '1 1 100%' : `1 1 ${c.w || 140}px` }}>
                  <span className="rp-lab">{c.label}</span>
                  <Cell col={c} value={r[c.k]} row={r} auto={c.k === 'nights' ? auto?.[i] : undefined} onChange={(v) => put(i, c.k, v)} />
                </label>
              ))}
            </div>
          ))}
        </div>
      ))}
      <button type="button" className="rl-btn" onClick={() => {
        const last = rows[rows.length - 1]
        const from = last?.to || last?.from
        keys.current = [...keys.current, ++seq]
        onChange([...rows, { from: from ? addDays(from, 1) : '' }])
      }}>{tr('rp_add_row')}</button>
    </div>
  )
}

/** The rows a trip's dates suggest: leaving, the days between, coming back. */
export function suggestRows(f) {
  if (!parse(f.start) || !parse(f.end) || daysBetween(f.start, f.end) < 0) return null
  const out = [{ from: f.start, text: tr('rp_leave_text', f.institution || ''), note: NOTES[0] }]
  if (daysBetween(f.start, f.end) >= 2) out.push({ from: addDays(f.start, 1), to: daysBetween(f.start, f.end) > 2 ? addDays(f.end, -1) : '', text: '' })
  if (daysBetween(f.start, f.end) >= 1) out.push({ from: f.end, text: tr('rp_return_text', f.institution || ''), note: NOTES[0] })
  return out
}

/** The detail schedule from the main one: same days, the default hours. */
export const detailFrom = (itin) => (itin || []).map((r) => ({ from: r.from, to: r.to, tfrom: '06:00', tto: '18:00', lines: r.text || '', note: r.note || '' }))

// ── photos ───────────────────────────────────────────────────────────────────
const MAX = 1600   // px on the long side: sharp on a printed page, ~300 KB each

/** A picture made upright and small, as a JPEG. */
async function shrink(file, max = MAX) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k)
  const cv = document.createElement('canvas')
  cv.width = w; cv.height = h
  cv.getContext('2d').drawImage(bmp, 0, 0, w, h)
  const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.85))
  return { blob, w, h }
}

export function Photos({ value, onChange, ctx }) {
  const list = Array.isArray(value) ? value : []
  const pick = useRef(null)
  const [busy, setBusy] = useState(0)
  const [over, setOver] = useState(false)
  const [at, setAt] = useState(-1)
  // the list as it is now: a removal or a move while photos go up must survive their arrival
  const now = useRef(list)
  now.current = list
  const add = async (picked) => {
    const files = [...(picked || [])].filter((f) => f.type.startsWith('image/'))
    const got = []
    setBusy(files.length)
    for (const f of files) {
      try {
        const { blob, w, h } = await shrink(f)
        const name = f.name.replace(/\.[^.]+$/, '') + '.jpg'
        const r = await fetch(`${PORTAL_BASE}/api/uploads?name=${encodeURIComponent(name)}`, {
          method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg', ...authHeaders() } })
        const up = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(up.detail || r.status)
        got.push({ id: up.id, name: up.name, w, h })
      } catch (err) { ctx.say?.(tr('rp_photo_failed', f.name, String(err.message || err))) }
      setBusy((n) => n - 1)
    }
    if (got.length) onChange([...now.current, ...got])
  }
  const move = (i, d) => { const n = [...list]; [n[i], n[i + d]] = [n[i + d], n[i]]; onChange(n) }
  const drop = (e) => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files) }
  return (
    <div className="rp-photos">
      {list.length > 0 && <div className="rp-photo-grid">{list.map((p, i) => (
        <figure key={p.id}>
          <img src={uploadUrl(p)} alt={p.name} title={tr('rp_photo_big')} onClick={() => setAt(i)} />
          <figcaption>
            <button type="button" className="rl-btn" disabled={i === 0} title={tr('rp_up')} onClick={() => move(i, -1)}>←</button>
            <button type="button" className="rl-btn" disabled={i === list.length - 1} title={tr('rp_down')} onClick={() => move(i, 1)}>→</button>
            <button type="button" className="rl-btn rp-x" title={tr('rp_remove_photo')} onClick={() => onChange(list.filter((_, j) => j !== i))}>×</button>
          </figcaption>
        </figure>
      ))}</div>}
      <button type="button" className={`rp-drop${over ? ' rp-over' : ''}`} disabled={busy > 0} onClick={() => pick.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <b>{busy > 0 ? tr('rp_photo_busy', busy) : tr('rp_photo_drop')}</b>
        <span className="rl-hint">{tr('rp_photo_hint')}</span>
      </button>
      <input ref={pick} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = '' }} />
      <Lightbox open={at >= 0 && at < list.length} src={list[at] ? uploadUrl(list[at]) : ''} alt={list[at]?.name}
        caption={list[at]?.name} index={at} count={list.length} onClose={() => setAt(-1)}
        onPrev={list.length > 1 ? () => setAt((i) => (i - 1 + list.length) % list.length) : undefined}
        onNext={list.length > 1 ? () => setAt((i) => (i + 1) % list.length) : undefined} />
    </div>
  )
}

// ── a purchase's papers ───────────────────────────────────────────────────────
const PAPER_MAX = 2400   // px: the small print of a photographed receipt stays readable

/** The statement of a purchase: a file as it is, a photo made smaller; dropped or picked. */
export function Papers({ value, onChange, ctx }) {
  const list = Array.isArray(value) ? value : []
  const pick = useRef(null)
  const [busy, setBusy] = useState(0)
  const [over, setOver] = useState(false)
  const now = useRef(list)   // as in Photos: what was removed meanwhile stays removed
  now.current = list
  const add = async (picked) => {
    const files = [...(picked || [])]
    const got = []
    setBusy(files.length)
    for (const f of files) {
      try {
        // A picture this browser cannot read goes up as it is; the service says no if it is not one it keeps.
        const small = f.type.startsWith('image/') ? await shrink(f, PAPER_MAX).catch(() => null) : null
        got.push(await uploadFile(small ? new File([small.blob], f.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : f))
      } catch (err) { ctx.say?.(tr('rp_photo_failed', f.name, String(err.message || err))) }
      setBusy((n) => n - 1)
    }
    if (got.length) onChange([...now.current, ...got])
  }
  const drop = (e) => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files) }
  return (
    <div className="rl-up rp-papers">
      {list.map((p) => (
        <div key={p.id} className="rl-up-row">
          {String(p.type || '').startsWith('image/')
            ? <img className="rl-up-thumb" src={uploadUrl(p)} alt="" loading="lazy" />
            : <span className="rl-up-kind">{(p.name.split('.').pop() || '').slice(0, 4)}</span>}
          <a className="rl-up-name" href={uploadUrl(p)} target="_blank" rel="noreferrer">{p.name}</a>
          <button type="button" className="rl-btn rp-x" title={tr('rp_remove_paper')} aria-label={tr('rp_remove_paper')}
            onClick={() => onChange(list.filter((x) => x.id !== p.id))}>×</button>
        </div>
      ))}
      <button type="button" className={`rp-drop rp-drop-slim${over ? ' rp-over' : ''}`} disabled={busy > 0} onClick={() => pick.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <b>{busy > 0 ? tr('rp_photo_busy', busy) : tr('rp_paper_drop')}</b>
        <span className="rl-hint">{tr('rp_paper_hint')}</span>
      </button>
      <input ref={pick} type="file" accept="image/*,.pdf,.hwp,.hwpx,.xls,.xlsx,.doc,.docx" multiple hidden
        onChange={(e) => { add(e.target.files); e.target.value = '' }} />
    </div>
  )
}

/** Where it was bought: earlier ones offered as you type, a web address opens. */
export function Site(p) {
  const at = webAddress(p.value)
  return <><Suggest {...p} />{at && <a className="rl-btn" href={at} target="_blank" rel="noreferrer">{tr('rp_open')}</a>}</>
}

// ── from a plan ──────────────────────────────────────────────────────────────
const CARRY = ['activity', 'title', 'purposes', 'start', 'end', 'country', 'institution', 'traveller', 'position', 'itin', 'detail']

// ── from its activity ────────────────────────────────────────────────────────
/** The activity (in Activities) this trip is, read for what it says. */
async function activityOf(link) {
  if (!link?.svc || !link?.id) return null
  const doc = await remoteDoc(link.svc, link.proj).catch(() => null)
  const act = (doc?.activities || []).find((a) => a.id === link.id)
  const pid = act?.place?.id ?? act?.place
  return act && { act, place: (doc?.places || []).find((x) => x.id === pid) || null }
}

/** The kit's link to an activity, and what the activity says fills what is still
 *  empty: when one is picked, and when a document made from an activity (Activities'
 *  계획서/보고서 쓰기) is opened with nothing yet written. */
export function ActivityRef(p) {
  const { value, onChange, rec, patch, ctx } = p
  const Edit = typeOf({ type: 'ref' }).Edit
  const fill = async (link, base) => {
    const got = await activityOf(link)
    const add = got ? fromActivity(base, got.act, got.place) : {}
    if (Object.keys(add).length) { patch(add); ctx.say?.(tr('rp_from_activity', got.act.name || '')) }
  }
  const first = useRef(true)
  // Opened with an activity already (a document Activities made): what the editor's
  // create() would have filled (who writes, the account), its plan picked for a
  // report — pulled only when 불러오기 is pressed — and what the activity says.
  useEffect(() => {
    if (first.current && value?.id) {
      const add = blanksFrom(rec, ctx.def?.item?.fill?.(rec, ctx.doc))
      if (Object.keys(add).length) patch(add)
      if (untouched(rec)) fill(value, { ...rec, ...add })
    }
    first.current = false
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  // The plan, once, whenever the document holding it arrives: a plan made in
  // Activities a moment ago may reach this page only after it opened.
  const planTried = useRef(false)
  useEffect(() => {
    if (planTried.current || !value?.id) return
    const plan = planFor(rec, ctx.doc?.reports)
    if (plan) { planTried.current = true; patch({ plan }) }
  }, [ctx.doc?.reports, value?.id])   // eslint-disable-line react-hooks/exhaustive-deps
  return <Edit {...p} onChange={(v) => { onChange(v); if (v?.id && v.id !== value?.id) fill(v, rec) }} />
}

/** A report's plan: pick one, and what the plan said comes in (what is written here is overwritten). */
export function FromPlan({ value, onChange, ctx, rec, patch }) {
  const plans = (ctx.doc?.reports || []).filter(isPlan)
    .sort((a, b) => String(b.start || '').localeCompare(String(a.start || '')))
  const plan = plans.find((p) => p.id === value)
  const pull = () => {
    if (!plan) return
    const carried = Object.fromEntries(CARRY.map((k) => [k, structuredClone(plan[k] ?? '')]))
    patch({ ...carried, plan: plan.id,
      actTitle: rec.actTitle || plan.title || '', actPurpose: rec.actPurpose || [].concat(plan.purposes || []).join(', ') })
    ctx.say?.(tr('rp_pulled', plan.title || ''))
  }
  return (
    <span className="rp-fromplan">
      <Select className="rl-in" search value={value || ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {plans.map((p) => <option key={p.id} value={p.id}>{`${p.start || ''} ${p.title || ''}`.trim() || p.id}</option>)}
      </Select>
      <button type="button" className="rl-btn" disabled={!plan} onClick={pull}>{tr('rp_pull')}</button>
    </span>
  )
}

// ── from another of the same kind (what clone was) ───────────────────────────
const SKIP = new Set(['id', 'createdAt', 'updatedAt', 'kind', 'plan', 'activity'])

/** Another plan (or report) like this one: pick it, and all it says comes in, here —
 *  but not which trip it is (the activity, the plan). */
export function SameKind({ ctx, rec, patch }) {
  const [id, setId] = useState('')
  const kind = rec.kind || 'trip_plan'
  const others = (ctx.doc?.reports || []).filter((r) => (r.kind || 'trip_plan') === kind && r.id !== rec.id)
    .sort((a, b) => String(b.start || '').localeCompare(String(a.start || '')))
  const src = others.find((r) => r.id === id)
  const pull = () => {
    if (!src) return
    patch(Object.fromEntries(Object.entries(src).filter(([k]) => !SKIP.has(k)).map(([k, v]) => [k, structuredClone(v)])))
    ctx.say?.(tr('rp_copied', src.title || ''))
  }
  return (
    <span className="rp-fromplan">
      <Select className="rl-in" search value={id} onChange={(e) => setId(e.target.value)}>
        <option value="">—</option>
        {others.map((r) => <option key={r.id} value={r.id}>{`${r.start || ''} ${r.title || ''}`.trim()}</option>)}
      </Select>
      <button type="button" className="rl-btn" disabled={!src} onClick={pull}>{tr('rp_pull')}</button>
    </span>
  )
}

// ── this year's earlier trips (a plan's annex) ───────────────────────────────
const placeOf = (r) => [r.country, r.institution].filter(Boolean).join('/')
const periodOf = (r) => {
  const a = parse(r.start), b = parse(r.end)
  if (!a) return ''
  const w = (d) => `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`
  if (!b) return w(a)
  const n = daysBetween(r.start, r.end)
  return `${w(a)} - ${w(b)} (${n}박 ${n + 1}일)`
}

/** Trips in this document set that began earlier the same year, one row per trip
 *  (a trip's report if it has one, else its plan). */
export function earlierTrips(f, doc) {
  const year = String(f.start || '').slice(0, 4)
  if (!year) return []
  const mine = (doc?.reports || []).filter((r) => isTrip(r) && r.id !== f.id && String(r.start || '').startsWith(year)
    && String(r.start) < String(f.start) && (!f.traveller || !r.traveller || r.traveller === f.traveller))
  const byTrip = new Map()
  for (const r of mine) {
    const k = `${r.start}|${r.end}`
    if (!byTrip.has(k) || r.kind === 'trip_report') byTrip.set(k, r)
  }
  return [...byTrip.values()].sort((a, b) => String(a.start).localeCompare(String(b.start))).map((r) => {
    const ps = [].concat(r.purposes || []).filter(Boolean)
    return { period: periodOf(r), who: r.traveller || '', places: placeOf(r),
      purposes: ps.length > 1 ? ps.map((p, i) => `${i + 1}. ${p}`).join('\n') : ps.join('') }
  })
}

// ── the document ─────────────────────────────────────────────────────────────
/** Save what is on screen, then ask the backend for the document and hand it over. */
export function MakeDocument({ f, ctx }) {
  const [busy, setBusy] = useState(false)
  const make = async () => {
    if (!f.id) { ctx.say?.(tr('rp_save_first')); return }
    setBusy(true)
    try {
      const had = (ctx.doc?.reports || []).find((r) => r.id === f.id)
      if (had && JSON.stringify(had) !== JSON.stringify(f)) {
        const ok = await ctx.commit({ reports: (ctx.doc.reports || []).map((r) => (r.id === f.id ? f : r)) })
        if (!ok) throw new Error(tr('rp_not_saved'))
      }
      const r = await fetch(`${PORTAL_BASE}/api/reports/${encodeURIComponent(f.id)}/document`, { headers: authHeaders() })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.status)
      const name = decodeURIComponent((r.headers.get('content-disposition') || '').split("''")[1] || 'report.hwpx')
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await r.blob())
      a.download = name
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
      ctx.say?.(tr('rp_made', name))
    } catch (err) { ctx.say?.(tr('rp_make_failed', String(err.message || err))) }
    setBusy(false)
  }
  return <button type="button" className="rl-btn rl-go" disabled={busy} onClick={make}>{busy ? tr('rp_making') : tr('rp_make')}</button>
}
