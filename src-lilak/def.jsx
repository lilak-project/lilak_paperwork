/**
 * reports — the declaration. One record is one document written from a form; its
 * kind picks the form and so the fields shown (`when`). The two first kinds:
 *
 *   trip_plan    국외출장계획안  (purpose, period, need/effect, schedules, this year's trips)
 *   trip_report  국외출장보고서  (the same trip, filled from its plan, plus what came of it)
 *
 * The editor's 문서 만들기 saves, then the backend fills the office's own .hwpx
 * (templates/<kind>.hwpx) with these words. A new kind = a template + its fields here
 * + its words in backend/values.py.
 *
 *   purchase     구매  (a tab of its own; 구분 소액구매 for now: where, whom, how much, its papers,
 *                received and inspected — purchase.js says its state)
 */
import './strings.js'
import { tr } from 'lilak-ui/i18n.jsx'
import { typeOf } from 'racklist'
import { isPlan, isReport, isTrip, isPurchase, dueOf, tookOf, stateOf, priceText, ticked, dated, webAddress } from './purchase.js'
import { ScheduleRows, Photos, Papers, Site, FromPlan, ActivityRef, SameKind, MakeDocument, TextRows, Suggest, autoNights, suggestRows, detailFrom, earlierTrips, NOTES, NATURES } from './parts.jsx'

const KINDS = [['trip_plan', tr('rp_kind_plan')], ['trip_report', tr('rp_kind_report')]]

// ── the purchases ───────────────────────────────────────────────────────────
const BUY_TYPES = [['small', tr('rp_small')]]          // 소액구매 first; the others join this list
const CURRENCIES = ['KRW', 'USD', 'EUR', 'JPY']
const STATE = { coming: tr('rp_s_coming'), late: tr('rp_s_late'), received: tr('rp_s_received'), inspected: tr('rp_s_inspected') }
const today = () => new Date().toLocaleDateString('sv')   // YYYY-MM-DD, here
const inBuys = (tab) => tab?.id === 'buys'
// A trip document's field: in its editor and on every tab but the purchases'.
const forTrips = (f) => ({ ...f, when: f.when || isTrip, ...(f.col ? { col: { ...f.col, when: (tab) => !inBuys(tab) } } : {}) })
const buys = (c) => ({ ...c, when: inBuys })
/** A tick and its day, in one group: either changes both (purchase.js). */
const tick = (k, label, day, group, w) => [
  { k, label, type: 'check', group, when: isPurchase, search: false, edit: (p) => {
    const Edit = typeOf({ type: 'check' }).Edit
    return <Edit {...p} onChange={(v) => p.patch(ticked(k, v))} /> } },
  { k: `${k}On`, label: day, type: 'date', group, when: isPurchase, col: buys({ w: 98, min: 90, drop: w }), tone: 'dim', edit: (p) => {
    const Edit = typeOf({ type: 'date' }).Edit
    return <Edit {...p} onChange={(v) => p.patch(dated(k, v))} /> } },
]
const BUY = [
  { k: 'buyType', label: tr('rp_b_type'), type: 'select', options: BUY_TYPES, when: isPurchase, col: buys({ w: 76, min: 60, drop: 1000 }), tone: 'dim' },
  { k: 'goods', label: tr('rp_b_goods'), type: 'text', width: 520, placeholder: tr('rp_b_goods_hint'), when: isPurchase, col: buys({ w: 180, min: 110 }), tone: 'ink' },
  { k: 'state', label: tr('rp_b_state'), type: 'text', get: (r) => (isPurchase(r) ? STATE[stateOf(r, today())] : ''), edit: false, when: isPurchase, col: buys({ w: 84, min: 70 }),
    cell: (r) => <span className={`rp-state rp-s-${stateOf(r, today())}`}>{STATE[stateOf(r, today())]}</span> },
  { k: 'site', label: tr('rp_b_site'), type: 'text', width: 380, placeholder: tr('rp_b_site_hint'), when: isPurchase, edit: (p) => <Site {...p} />, col: buys({ w: 106, min: 70, drop: 800 }), tone: 'dim',
    cell: (r) => (webAddress(r.site)
      ? <a className="rl-lnk" href={webAddress(r.site)} title={r.site} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{new URL(webAddress(r.site)).hostname.replace(/^www\./, '')}</a>
      : r.site || '·') },
  { k: 'vendor', label: tr('rp_b_vendor'), type: 'text', width: 380, when: isPurchase, edit: (p) => <Suggest {...p} />, col: buys({ w: 106, min: 70 }) },
  { k: 'price', label: tr('rp_b_price'), type: 'number', group: tr('rp_g_price'), when: isPurchase, col: buys({ w: 92, min: 70, label: tr('rp_g_price') }),
    cell: (r) => priceText(r) || '·' },
  { k: 'currency', label: tr('rp_b_currency'), type: 'select', options: CURRENCIES, group: tr('rp_g_price'), when: isPurchase, search: false },
  { k: 'bought', label: tr('rp_b_date'), type: 'date', when: isPurchase, col: buys({ w: 98, min: 90 }), tone: 'dim' },
  { k: 'lead', label: tr('rp_b_lead'), type: 'number', when: isPurchase, search: false, col: buys({ w: 84, min: 60, drop: 1100 }), tone: 'dim', hint: tr('rp_b_lead_hint'),
    cell: (r) => (tookOf(r) != null ? tr('rp_took', tookOf(r)) : r.lead === '' || r.lead == null ? '·' : tr('rp_days', r.lead)) },
  { k: 'due', label: tr('rp_b_due'), type: 'date', get: (r) => (isPurchase(r) ? dueOf(r) : ''), edit: false, when: isPurchase, col: buys({ w: 98, min: 90, drop: 900 }), tone: 'dim' },
  { k: 'papers', label: tr('rp_b_papers'), type: 'uploads', when: isPurchase, edit: (p) => <Papers {...p} />, col: buys({ w: 84, min: 50, drop: 900 }) },
  ...tick('received', tr('rp_b_received'), tr('rp_b_received_on'), tr('rp_g_received'), 1300),
  ...tick('inspected', tr('rp_b_inspected'), tr('rp_b_inspected_on'), tr('rp_g_inspected'), 700),
  { k: 'inspectedPapers', label: tr('rp_b_inspected_papers'), type: 'uploads', when: isPurchase, edit: (p) => <Papers {...p} />, col: buys({ w: 104, min: 50, drop: 1000 }) },
  { k: 'memo', label: tr('rp_b_memo'), type: 'longtext', rows: 2, when: isPurchase },
]
const BUY_NEEDS = ['goods', 'site', 'vendor', 'price', 'bought', 'papers']

// `row`: the line of the entry a cell sits on (rp ScheduleRows)
const ITIN = [
  { k: 'from', label: tr('rp_c_from'), type: 'date', w: 130 },
  { k: 'to', label: tr('rp_c_to'), type: 'date', w: 130 },
  { k: 'nights', label: tr('rp_c_nights'), w: 70 },
  { k: 'text', label: tr('rp_c_text'), wide: true, row: 1 },
  { k: 'note', label: tr('rp_c_note'), type: 'choice', options: NOTES, wide: true, row: 2 },
]
const DETAIL = [
  { k: 'from', label: tr('rp_c_from'), type: 'date', w: 130 },
  { k: 'to', label: tr('rp_c_to'), type: 'date', w: 130 },
  { k: 'tfrom', label: tr('rp_c_tfrom'), type: 'time', dflt: '06:00', w: 130, row: 1 },
  { k: 'tto', label: tr('rp_c_tto'), type: 'time', dflt: '18:00', w: 130, row: 1 },
  { k: 'lines', label: tr('rp_c_lines'), type: 'lines', wide: true, row: 2, placeholder: tr('rp_lines_hint') },
  { k: 'note', label: tr('rp_c_transport'), type: 'choice', options: NOTES, wide: true, row: 3 },
]
const PRIOR = [
  { k: 'period', label: tr('rp_c_period'), w: 260 },
  { k: 'who', label: tr('rp_c_who'), w: 100 },
  { k: 'places', label: tr('rp_c_places'), type: 'lines', wide: true, row: 1, placeholder: tr('rp_places_hint') },
  { k: 'purposes', label: tr('rp_c_purposes'), type: 'lines', wide: true, row: 2 },
]

// Rows, photos: stored as they are (the kit's text type would make them a string).
const DATA = { empty: () => [], text: (v) => (Array.isArray(v) && v.length ? String(v.length) : '') }
const lines = (label, rows = 4) => ({ type: 'longtext', rows, placeholder: label })

const OPTIONAL = new Set(['copyPlan', 'copyReport', 'made', 'plan', 'activity', 'flightOut', 'mileOut', 'mileNoteOut', 'flightIn', 'mileIn', 'mileNoteIn', 'tags'])
const REQUIRED_COLOR = 'var(--rk-brand, #7c2d12)'   // the service's own colour (its manifest's)
let needed = []

const def = {
  name: 'paperwork', title: tr('rp_title'), unit: tr('rp_unit'), key: 'rp',
  item: {
    key: 'reports', noun: tr('rp_noun'), allLabel: tr('rp_all'),
    tabs: [
      { id: 'all', label: tr('rp_tab_trips'), keep: (r) => !isPurchase(r), seed: { kind: 'trip_plan' } },
      { id: 'buys', label: tr('rp_tab_buys'), keep: isPurchase, seed: { kind: 'purchase', buyType: 'small', currency: 'KRW' } },
    ],
    // no 등록: a new one saves itself once something is typed
    autoCreate: true,
    // no clone: 다른 계획안/보고서 불러오기 fills this one instead
    clone: false,
    // what the document needs, its label lit (the rest — flights, the activity link, tags — may stay empty)
    applies: (r) => ({ color: REQUIRED_COLOR, fields: isPurchase(r) ? BUY_NEEDS : needed }),
    label: (r) => (isPurchase(r) ? r.goods || r.vendor : r.title) || tr('rp_noun'),
    order: { k: 'start', dir: -1 },
    // purchases have no trip dates: one with no day yet first, then the last bought
    tie: () => (a, b) => String(b.bought || '9').localeCompare(String(a.bought || '9')),
    // what a new one starts with: who wrote the last one
    fill: (r, doc) => {
      if (isPurchase(r)) return { ...r, buyType: r.buyType || 'small', currency: r.currency || 'KRW' }
      const last = (doc?.reports || []).filter((x) => x.id !== r.id && x.traveller).sort((a, b) => String(b.start).localeCompare(String(a.start)))[0]
      const lastPlan = (doc?.reports || []).filter((x) => x.id !== r.id && isPlan(x) && x.account).sort((a, b) => String(b.start).localeCompare(String(a.start)))[0]
      return {
        ...r, kind: r.kind || 'trip_plan',
        traveller: r.traveller || last?.traveller || '', position: r.position || last?.position || '',
        // the account the last plan was paid from (the code keeps none of its own)
        ...(isPlan(r) ? { account: r.account || lastPlan?.account || '' } : {}),
        ...(isReport(r) ? { nature: r.nature || NATURES[0], remarks: r.remarks || '-' } : {}),
      }
    },
    actions: (f, setF, ctx) => (isPurchase(f) ? null : <MakeDocument f={f} ctx={ctx} />),
    fields: [
      ...BUY,
      ...[
      { k: 'kind', label: tr('rp_f_kind'), type: 'select', options: KINDS, default: 'trip_plan', col: { w: 110, min: 80 } },
      { k: 'copyPlan', label: tr('rp_f_copy_plan'), type: 'text', store: false, search: false, when: isPlan, edit: (p) => <SameKind {...p} /> },
      { k: 'copyReport', label: tr('rp_f_copy_report'), type: 'text', store: false, search: false, when: isReport, edit: (p) => <SameKind {...p} /> },
      { k: 'plan', label: tr('rp_f_plan'), type: 'text', when: isReport, search: false,
        edit: (p) => <FromPlan {...p} /> },
      // the activity (in Activities) this trip is; it lists its reports in turn
      { k: 'activity', label: tr('rp_f_activity'), type: 'ref', search: false,
        to: { svc: 'activities', item: 'activities', label: (a) => `${a.start || ''} ${a.name || ''}`.trim() },
        edit: (p) => <ActivityRef {...p} /> },
      { k: 'title', label: tr('rp_f_title'), type: 'text', width: 520, hint: tr('rp_title_hint'), col: { w: 340, min: 140 }, tone: 'ink' },
      { k: 'start', label: tr('rp_f_start'), type: 'date', group: tr('rp_g_period'), col: { w: 96, min: 80 }, tone: 'dim' },
      { k: 'end', label: tr('rp_f_end'), type: 'date', group: tr('rp_g_period'), col: { w: 96, min: 80, drop: 900 }, tone: 'dim' },
      { k: 'country', label: tr('rp_f_country'), type: 'text', width: 120, group: tr('rp_g_visit'), col: { w: 70, min: 50 }, tone: 'dim' },
      { k: 'institution', label: tr('rp_f_institution'), type: 'text', width: 260, group: tr('rp_g_visit'), col: { w: 120, min: 60 } },
      { k: 'traveller', label: tr('rp_f_traveller'), type: 'text', width: 120, group: tr('rp_g_who'), col: { w: 70, min: 50, drop: 1000 }, tone: 'dim' },
      { k: 'position', label: tr('rp_f_position'), type: 'text', width: 260, group: tr('rp_g_who') },
      { k: 'nature', label: tr('rp_f_nature'), type: 'select', options: NATURES, default: NATURES[0], when: isReport },
      { k: 'purposes', label: tr('rp_f_purposes'), type: 'list', width: 520, edit: (p) => <TextRows {...p} /> },
      { k: 'needs', label: tr('rp_f_needs'), ...lines(tr('rp_bullets_hint')), when: isPlan },
      { k: 'effects', label: tr('rp_f_effects'), ...lines(tr('rp_bullets_hint')), when: isPlan },
      { k: 'itin', label: tr('rp_f_itin'), type: DATA, search: false,
        edit: ({ value, onChange, rec }) => (
          <div className="rp-wrap">
            <ScheduleRows value={value} onChange={onChange} cols={ITIN} autos={autoNights} />
            <div className="rp-under">
              <button type="button" className="rl-btn" disabled={!rec.start || !rec.end}
                onClick={() => onChange(suggestRows(rec) || [])}>{tr('rp_suggest')}</button>
              <span className="rl-hint">{tr('rp_nights_hint')}</span>
            </div>
          </div>
        ) },
      { k: 'detail', label: tr('rp_f_detail'), type: DATA, search: false,
        edit: ({ value, onChange, rec }) => (
          <div className="rp-wrap">
            <ScheduleRows value={value} onChange={onChange} cols={DETAIL} />
            <div className="rp-under">
              <button type="button" className="rl-btn" disabled={!(rec.itin || []).length}
                onClick={() => onChange(detailFrom(rec.itin))}>{tr('rp_detail_from_itin')}</button>
            </div>
          </div>
        ) },
      // report: flights, the activity, photos, what came of it
      { k: 'flightOut', label: tr('rp_f_flight_out'), type: 'text', width: 180, group: tr('rp_g_out'), when: isReport, placeholder: '대한항공 KE2101' },
      { k: 'mileOut', label: tr('rp_f_mile'), type: 'text', width: 80, group: tr('rp_g_out'), when: isReport },
      { k: 'mileNoteOut', label: tr('rp_f_mile_note'), type: 'text', width: 80, group: tr('rp_g_out'), when: isReport },
      { k: 'flightIn', label: tr('rp_f_flight_in'), type: 'text', width: 180, group: tr('rp_g_in'), when: isReport },
      { k: 'mileIn', label: tr('rp_f_mile'), type: 'text', width: 80, group: tr('rp_g_in'), when: isReport },
      { k: 'mileNoteIn', label: tr('rp_f_mile_note'), type: 'text', width: 80, group: tr('rp_g_in'), when: isReport },
      { k: 'actTitle', label: tr('rp_f_act_title'), type: 'text', width: 520, when: isReport },
      { k: 'actPurpose', label: tr('rp_f_act_purpose'), type: 'text', width: 520, when: isReport },
      { k: 'actVisit', label: tr('rp_f_act_visit'), type: 'text', width: 520, when: isReport, placeholder: tr('rp_visit_hint'),
        edit: (p) => <Suggest {...p} /> },
      { k: 'actLines', label: tr('rp_f_act_lines'), ...lines(tr('rp_bullets_hint'), 8), when: isReport },
      { k: 'photos', label: tr('rp_f_photos'), type: DATA, search: false, when: isReport, edit: (p) => <Photos {...p} /> },
      { k: 'insights', label: tr('rp_f_insights'), ...lines(tr('rp_insights_hint'), 6), when: isReport },
      { k: 'remarks', label: tr('rp_f_remarks'), type: 'text', width: 520, default: '-', when: isReport },
      // plan: where the money comes from, and this year's earlier trips (the annex)
      { k: 'account', label: tr('rp_f_account'), type: 'text', width: 420, when: isPlan, placeholder: tr('rp_account_hint') },
      { k: 'prior', label: tr('rp_f_prior'), type: DATA, search: false, when: isPlan,
        edit: ({ value, onChange, rec, ctx }) => (
          <div className="rp-wrap">
            <ScheduleRows value={value} onChange={onChange} cols={PRIOR} />
            <div className="rp-under">
              <button type="button" className="rl-btn" disabled={!rec.start}
                onClick={() => {
                  const got = earlierTrips(rec, ctx.doc)
                  onChange(got)
                  ctx.say?.(tr('rp_prior_found', got.length))
                }}>{tr('rp_prior_pull')}</button>
            </div>
          </div>
        ) },
      // the list's column: when the record was made
      { k: 'made', label: tr('rp_f_made'), type: 'date', get: (r) => String(r.createdAt || '').slice(0, 10), edit: false,
        col: { w: 92, min: 80 }, tone: 'dim' },
      ].map(forTrips),
    ],
  },
  classes: [],
}
needed = def.item.fields.map((f) => f.k).filter((k) => !OPTIONAL.has(k) && !BUY.some((b) => b.k === k))
export default def
