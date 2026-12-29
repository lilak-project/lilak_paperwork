import './strings.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { tr } from 'lilak-ui/i18n.jsx'
import Select, { Combo } from 'lilak-ui/components/Select.jsx'
import Lightbox from 'lilak-ui/components/Lightbox.jsx'
import { PORTAL_BASE, authHeaders, uploadUrl, uploadFile, typeOf, remoteDoc, IconButton, meClass } from 'racklist'
import { blank, fromActivity, untouched, blanksFrom, planOf } from './activity.js'
import { parse, addDays, daysBetween, brokenDates } from './dates.js'
import { MANY, isTrip, webAddress } from './purchase.js'
import { RackX, Ico } from 'racklist/iconbutton.jsx'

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
          <RackX title={tr('rp_remove_row')} onClick={() => onChange(rows.filter((_, j) => j !== i))} />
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
    <Combo className="rl-in" style={{ width: '100%', maxWidth: field.width }} value={value || ''} options={said}
      placeholder={field.placeholder} onChange={onChange} />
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
        <Combo className="rl-in" value={value || ''} placeholder={col.placeholder} options={col.options || []} onChange={onChange} />
      </span>
    )
  }
  return <input className={`rl-in${col.person ? meClass(value) : ''}`} style={st} value={value || ''} placeholder={auto ?? col.placeholder}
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
            <button type="button" className="rl-btn rl-key" disabled={i === 0} title={tr('rp_up')} onClick={() => move(i, -1)}><Ico name="arrow-up" /></button>
            <button type="button" className="rl-btn rl-key" disabled={i === rows.length - 1} title={tr('rp_down')} onClick={() => move(i, 1)}><Ico name="arrow-down" /></button>
            <RackX title={tr('rp_remove_row')} onClick={() => drop(i)} />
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
export async function shrink(file, max = MAX) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    .catch(() => { throw new Error(tr('rp_photo_unread')) })   // an iPhone's HEIC outside Safari
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k)
  const cv = document.createElement('canvas')
  cv.width = w; cv.height = h
  cv.getContext('2d').drawImage(bmp, 0, 0, w, h)
  const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.85))
  return { blob, w, h }
}

/** Under the first MANY of `n` things: the rest, and back. */
const More = ({ n, all, setAll }) => n > MANY && (
  <button type="button" className="rl-btn rp-more" aria-expanded={all} onClick={() => setAll(!all)}>
    {all ? tr('rp_first_n', MANY) : tr('rp_all_n', n)}<span aria-hidden="true"><Ico name={all ? 'caret-up' : 'caret-down'} /></span></button>)

export function Photos({ value, onChange, ctx, hint = tr('rp_photo_hint') }) {
  const list = Array.isArray(value) ? value : []
  const pick = useRef(null)
  const [busy, setBusy] = useState(0)
  const [over, setOver] = useState(false)
  const [at, setAt] = useState(-1)
  const [all, setAll] = useState(false)
  // the list as it is now: a removal or a move while photos go up must survive their arrival
  const now = useRef(list)
  now.current = list
  // one more under the area as soon as it is up; `now` moves at once, the next may land before a render
  const put = (it) => { now.current = [...now.current, it]; onChange(now.current) }
  const add = async (picked) => {
    const files = [...(picked || [])].filter((f) => f.type.startsWith('image/') || /\.hei[cf]$/i.test(f.name))
    setAll(true)              // the new ones come last: seen as they arrive
    setBusy(files.length)
    for (const f of files) {
      try {
        const { blob, w, h } = await shrink(f)
        const name = f.name.replace(/\.[^.]+$/, '') + '.jpg'
        const r = await fetch(`${PORTAL_BASE}/api/uploads?name=${encodeURIComponent(name)}`, {
          method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg', ...authHeaders() } })
        const up = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(up.detail || r.status)
        put({ id: up.id, name: up.name, w, h })
      } catch (err) { ctx.say?.(tr('rp_photo_failed', f.name, String(err.message || err))) }
      setBusy((n) => n - 1)
    }
  }
  const move = (i, d) => { const n = [...list]; [n[i], n[i + d]] = [n[i + d], n[i]]; onChange(n) }
  const drop = (e) => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files) }
  return (
    <div className="rp-photos">
      <button type="button" className={`rp-drop${over ? ' rp-over' : ''}`} disabled={busy > 0} onClick={() => pick.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <b>{busy > 0 ? tr('rp_photo_busy', busy) : tr('rp_photo_drop')}</b>
        <span className="rl-hint">{hint}</span>
      </button>
      <input ref={pick} type="file" accept="image/*,.heic,.heif" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = '' }} />
      {list.length > 0 && <div className="rp-photo-grid">{(all ? list : list.slice(0, MANY)).map((p, i) => (
        <figure key={p.id}>
          <img src={uploadUrl(p)} alt={p.name} title={tr('rp_photo_big')} onClick={() => setAt(i)} />
          <figcaption>
            <button type="button" className="rl-btn rl-key" disabled={i === 0} title={tr('rp_up')} onClick={() => move(i, -1)}><Ico name="arrow-left" /></button>
            <button type="button" className="rl-btn rl-key" disabled={i === list.length - 1} title={tr('rp_down')} onClick={() => move(i, 1)}><Ico name="arrow-right" /></button>
            <RackX title={tr('rp_remove_photo')} onClick={() => onChange(list.filter((_, j) => j !== i))} />
          </figcaption>
        </figure>
      ))}</div>}
      <More n={list.length} all={all} setAll={setAll} />
      <Lightbox open={at >= 0 && at < list.length} src={list[at] ? uploadUrl(list[at]) : ''} alt={list[at]?.name}
        caption={list[at]?.name} index={at} count={list.length} onClose={() => setAt(-1)}
        onPrev={list.length > 1 ? () => setAt((i) => (i - 1 + list.length) % list.length) : undefined}
        onNext={list.length > 1 ? () => setAt((i) => (i + 1) % list.length) : undefined} />
    </div>
  )
}

// ── a purchase's papers ───────────────────────────────────────────────────────
export const PAPER_MAX = 2400   // px: the small print of a photographed receipt stays readable

/** A new one, before anything else: which kind it is, one big button each. The pick opens the draft
 *  again as that kind (a seed), so nothing is saved until something is typed. */
export const PickKind = ({ kinds, onPick }) => (
  <div className="rp-kinds">
    {kinds.map(([k, label, hint]) => (
      <button key={k} type="button" className="rp-drop rp-kind" onClick={() => onPick(k)}>
        <b>{label}</b><span className="rl-hint">{hint}</span>
      </button>
    ))}
  </div>
)

/** The kind, on the bar (where a note has its mode). */
export const KindSelect = ({ kinds, value, onPick }) => (
  <Select className="rl-in" steady value={value} aria-label={tr('rp_f_kind')} onChange={(e) => onPick(e.target.value)}>
    {kinds.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
  </Select>
)

/** Files of a purchase: a file as it is, a photo made smaller; dropped or picked. */
export function Papers({ value, onChange, ctx, hint = tr('rp_paper_hint') }) {
  const list = Array.isArray(value) ? value : []
  const pick = useRef(null)
  const [busy, setBusy] = useState(0)
  const [over, setOver] = useState(false)
  const [all, setAll] = useState(false)
  const now = useRef(list)   // as in Photos: what was removed meanwhile stays removed
  now.current = list
  const put = (it) => { now.current = [...now.current, it]; onChange(now.current) }   // as in Photos
  const add = async (picked) => {
    const files = [...(picked || [])]
    setAll(true)
    setBusy(files.length)
    for (const f of files) {
      try {
        // A picture this browser cannot read goes up as it is.
        const small = f.type.startsWith('image/') ? await shrink(f, PAPER_MAX).catch(() => null) : null
        put(await uploadFile(small ? new File([small.blob], f.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : f))
      } catch (err) { ctx.say?.(tr('rp_photo_failed', f.name, String(err.message || err))) }
      setBusy((n) => n - 1)
    }
  }
  const drop = (e) => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files) }
  return (
    <div className="rl-up rp-papers">
      <button type="button" className={`rp-drop${over ? ' rp-over' : ''}`} disabled={busy > 0} onClick={() => pick.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <b>{busy > 0 ? tr('rp_photo_busy', busy) : tr('rp_paper_drop')}</b>
        <span className="rl-hint">{hint}</span>
      </button>
      <input ref={pick} type="file" accept="image/*,.pdf,.hwp,.hwpx,.xls,.xlsx,.doc,.docx" multiple hidden
        onChange={(e) => { add(e.target.files); e.target.value = '' }} />
      {(all ? list : list.slice(0, MANY)).map((p) => (
        <div key={p.id} className="rl-up-row">
          {String(p.type || '').startsWith('image/')
            ? <img className="rl-up-thumb" src={uploadUrl(p)} alt="" loading="lazy" />
            : <span className="rl-up-kind">{(p.name.split('.').pop() || '').slice(0, 4)}</span>}
          <a className="rl-up-name" href={uploadUrl(p)} target="_blank" rel="noreferrer">{p.name}</a>
          <RackX title={tr('rp_remove_paper')} aria-label={tr('rp_remove_paper')}
            onClick={() => onChange(list.filter((x) => x.id !== p.id))} />
        </div>
      ))}
      <More n={list.length} all={all} setAll={setAll} />
    </div>
  )
}

/** The first photo of a purchase, small, on its line in the list. */
// ponytail: the photo itself (~300 KB, lazy), not a thumbnail file; make those if the list gets slow
export const Thumb = ({ p, n }) => <span className="rp-thumb"><img src={uploadUrl(p)} alt="" loading="lazy" />{n > 1 && <i>{n}</i>}</span>

/** Where it was bought: earlier ones offered as you type, a web address opens. */
export function Site(p) {
  const at = webAddress(p.value)
  return <><Suggest {...p} />{at && <a className="rl-btn" href={at} target="_blank" rel="noreferrer">{tr('rp_open')}</a>}</>
}

// ── the parts of a long form ─────────────────────────────────────────────────
// One speed however far it goes (the browser's own smooth scroll sets its own pace). A wheel or a touch stops it.
const SPEED = 6   // px a ms
/** Which part is being read: the last whose heading has come up to `top` (`heads`: [key, its top]). */
export const partAt = (heads, top) => heads.reduce((at, [k, y]) => (y <= top + 8 ? k : at), heads[0][0])
function glide(el, by) {
  const from = el.scrollTop, to = Math.max(0, Math.min(from + by, el.scrollHeight - el.clientHeight))
  cancelAnimationFrame(el.rpGlide)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.scrollTop = to; return }
  const t0 = performance.now(), stop = () => cancelAnimationFrame(el.rpGlide)
  const step = (t) => {
    const gone = Math.max(0, t - t0) * SPEED, left = Math.abs(to - from) - gone
    el.scrollTop = left > 0 ? from + Math.sign(to - from) * gone : to
    if (left > 0) el.rpGlide = requestAnimationFrame(step)
  }
  el.rpGlide = requestAnimationFrame(step)
  for (const e of ['wheel', 'touchstart']) el.addEventListener(e, stop, { once: true, passive: true })
}
/** The parts' names on the bar that stays at the top, the one being read underlined; pressing one brings
 *  its heading right under the bar. */
export function PartButtons({ parts }) {
  const box = useRef(null), held = useRef(false)
  const [at, setAt] = useState(parts[0][0])
  const paneOf = () => box.current?.closest('.rl-edit')?.lastElementChild      // the fields: they scroll, the bar does not
  const headOf = (pane, k) => pane?.querySelector(`[data-part="${k}"]`)?.closest('.rl-fv')
  useEffect(() => {
    const edit = box.current?.closest('.rl-edit')
    if (!edit) return undefined
    const look = () => {
      const pane = paneOf()
      if (!held.current && pane) setAt(partAt(parts.map(([k]) => [k, headOf(pane, k)?.getBoundingClientRect().top]), pane.getBoundingClientRect().top))
    }
    // The one pressed stays marked though the form ends before it reaches the top, until it is scrolled by hand.
    const free = (e) => { if (!box.current?.contains(e.target)) held.current = false }
    held.current = false
    look()
    const by = ['wheel', 'touchmove', 'pointerdown', 'keydown']
    edit.addEventListener('scroll', look, { capture: true, passive: true })
    by.forEach((e) => edit.addEventListener(e, free, { passive: true }))
    return () => { edit.removeEventListener('scroll', look, true); by.forEach((e) => edit.removeEventListener(e, free)) }
  }, [parts])   // eslint-disable-line react-hooks/exhaustive-deps
  const go = (k) => () => {
    const pane = paneOf(), head = headOf(pane, k)
    if (!head) return
    held.current = true
    setAt(k)
    glide(pane, head.getBoundingClientRect().top - pane.getBoundingClientRect().top)
  }
  return <span className="rp-tabs" ref={box}>{parts.map(([k, label]) => (
    <button key={k} type="button" className={`rl-btn rp-tab${at === k ? ' on' : ''}`} aria-current={at === k || undefined}
      title={tr('rp_go_part', label)} onClick={go(k)}>{label}</button>))}</span>
}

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
  // create() would have filled (who writes, the account), and what the activity says.
  useEffect(() => {
    if (first.current && value?.id) {
      const add = blanksFrom(rec, ctx.def?.item?.fill?.(rec, ctx.doc))
      if (Object.keys(add).length) patch(add)
      if (untouched(rec)) fill(value, { ...rec, ...add })
    }
    first.current = false
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  return <Edit {...p} onChange={(v) => { onChange(v); if (v?.id && v.id !== value?.id) fill(v, rec) }} />
}

/** The plan of this trip still kept as a record of its own (activity.js planOf): what it says comes into
 *  the fields empty here; nothing written is replaced, and the other record is left for the owner to delete. */
export function OldPlan({ ctx, rec, patch }) {
  const plan = planOf(rec, ctx.doc?.reports)
  if (!plan) return null
  const add = blanksFrom(rec, Object.fromEntries(Object.entries(plan).filter(([k]) => !SKIP.has(k))))
  // written differently in the two: this record's words are the ones kept, so say which before the plan is deleted
  const differ = ctx.def.item.fields.filter((f) => !SKIP.has(f.k) && f.store !== false && !f.get && !blank(plan[f.k]) && !(f.k in add)
    && JSON.stringify(plan[f.k]) !== JSON.stringify(rec[f.k])).map((f) => f.label)
  const pull = () => { patch(structuredClone(add)); ctx.say?.(tr('rp_pulled', plan.title || '')) }
  return (
    <span className="rp-fromplan">
      <button type="button" className="rl-btn" disabled={!Object.keys(add).length} title={`${plan.start || ''} ${plan.title || ''}`.trim()} onClick={pull}>{tr('rp_pull_blank')}</button>
      <span className="rl-hint">{[tr(Object.keys(add).length ? 'rp_old_plan_hint' : 'rp_old_plan_done'), differ.length ? tr('rp_old_plan_differ', [...new Set(differ)].join(', ')) : ''].filter(Boolean).join(' · ')}</span>
    </span>
  )
}

// ── from another trip (what clone was) ───────────────────────────────────────
const SKIP = new Set(['id', 'createdAt', 'updatedAt', 'kind', 'plan', 'activity', 'made', 'written', 'planOn', 'reportOn', 'stage',
  'bFare', 'bFee', 'bInsure', 'bMealCut', 'bMealNote', 'bRate', 'bLodging'])     // what that trip cost

/** Another trip like this one: pick it, and what it says comes in, here — but not which trip it is
 *  (the activity) nor `skip` (what came of that one: the return report's own fields). */
export function OtherTrip({ ctx, rec, patch, skip = [] }) {
  const [id, setId] = useState('')
  const others = (ctx.doc?.reports || []).filter((r) => isTrip(r) && r.id !== rec.id)
    .sort((a, b) => String(b.start || '').localeCompare(String(a.start || '')))
  const src = others.find((r) => r.id === id)
  const pull = () => {
    if (!src) return
    const got = blanksFrom({}, Object.fromEntries(Object.entries(src).filter(([k]) => !SKIP.has(k) && !skip.includes(k))))
    patch(structuredClone(got))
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
 *  (one with a plan of its own from before counts once). */
export function earlierTrips(f, doc) {
  const year = String(f.start || '').slice(0, 4)
  if (!year) return []
  const mine = (doc?.reports || []).filter((r) => isTrip(r) && r.id !== f.id && String(r.start || '').startsWith(year)
    && String(r.start) < String(f.start) && (!f.traveller || !r.traveller || r.traveller === f.traveller))
  const byTrip = new Map()
  for (const r of mine) {
    const k = `${r.start}|${r.end}`
    if (!byTrip.has(k) || r.kind !== 'trip_plan') byTrip.set(k, r)
  }
  return [...byTrip.values()].sort((a, b) => String(a.start).localeCompare(String(b.start))).map((r) => {
    const ps = [].concat(r.purposes || []).filter(Boolean)
    return { period: periodOf(r), who: r.traveller || '', places: placeOf(r),
      purposes: ps.length > 1 ? ps.map((p, i) => `${i + 1}. ${p}`).join('\n') : ps.join('') }
  })
}

// ── the document ─────────────────────────────────────────────────────────────
/** One of the trip's two documents (`form`), an icon on its part's heading: save what is on screen, then ask the backend for that form filled. */
export function MakeDocument({ f, ctx, form, label }) {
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
      const r = await fetch(`${PORTAL_BASE}/api/reports/${encodeURIComponent(f.id)}/document?form=${form}`, { headers: authHeaders() })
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
  return <IconButton icon="file-hwpx" className="rp-get" disabled={busy}
    title={busy ? tr('rp_making') : `${label} · ${tr('rp_make_hint')}`} onClick={make} />
}
