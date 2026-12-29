/**
 * reports — the declaration. A record's kind picks the fields shown (`when`):
 *
 *   trip         보고서  one trip abroad, both its documents: what they share, then what only
 *                the 계획서 wants (need, effect, account, this year's trips), then what only the
 *                귀국보고서 wants (flights, what was done, photos, what came of it), then its files. A plan and a
 *                report were a record each once (trip_plan, trip_report): still read, as a trip.
 *
 * Its two buttons save, then the backend fills the office's own .hwpx
 * (templates/trip_plan.hwpx, trip_report.hwpx) with these words (backend/values.py).
 *
 *   purchase     구매  (where, whom, how much, its papers, received and inspected —
 *                purchase.js says its state)
 *
 *   shelf        자료  files that belong to no purchase: a name and a folder of them
 *
 * Every file of a record is seen as one folder (files.jsx), whichever field holds it.
 *
 * All of them are one list, told apart by 종류 (on the editor's bar; 메뉴 → 필터 picks by it): the columns
 * (LIST) are read from the trip or from the purchase, whichever the record is.
 */
import './strings.js'
import { tr } from 'lilak-ui/i18n.jsx'
import { typeOf, IC } from 'racklist'
import { Ico } from 'racklist/iconbutton.jsx'
import { planOf } from './activity.js'
import { isTrip, isPurchase, isShelf, HOWS, byContract, inWon, fromAbroad, dueOf, tookOf, stateOf, stageOf, STAGES, HELDS, priceText, ticked, dated, nameOf, dayOf, untilOf, atOf, picturesOf, unitOf, unitText } from './purchase.js'
import { Folder } from './files.jsx'
import { ScheduleRows, Photos, Papers, PartButtons, PickKind, KindSelect, Thumb, Site, OldPlan, ActivityRef, OtherTrip, MakeDocument, TextRows, Suggest, autoNights, suggestRows, detailFrom, earlierTrips, NOTES, NATURES } from './parts.jsx'

const KINDS = [['trip', tr('rp_kind_trip')], ['purchase', tr('rp_small')], ['shelf', tr('rp_shelf')]]
const KIND_HINTS = { trip: tr('rp_kind_trip_hint'), purchase: tr('rp_small_hint'), shelf: tr('rp_shelf_hint') }
const KIND_ICONS = { trip: 'airplane', purchase: 'shopping-cart-simple', shelf: 'folder' }
const kindOf = (r) => (isPurchase(r) || isShelf(r) ? r.kind : 'trip')
const kindText = (r) => KINDS.find(([k]) => k === kindOf(r))[1]
const kept = (r) => isPurchase(r) || isShelf(r)
// A new one not told its kind yet: only the choice is shown (a stored record with no kind is a trip).
const unpicked = (r, at) => !!at?.draft && !r.kind

// Rows, photos: stored as they are (the kit's text type would make them a string).
const DATA = { empty: () => [], text: (v) => (Array.isArray(v) && v.length ? String(v.length) : '') }

// ── the purchases ───────────────────────────────────────────────────────────
const CURRENCIES = ['KRW', 'USD', 'EUR', 'JPY']
const HOW = HOWS.map((k) => [k, tr(`rp_how_${k}`)])
// a purchase's state, or how far a trip's documents have got (purchase.js); each its colour (reports.css .rp-s-*)
const stateKey = (r) => (isPurchase(r) ? stateOf(r, today()) : isTrip(r) ? stageOf(r) : '')
const stateText = (r) => (stateKey(r) ? tr(`rp_s_${stateKey(r)}`) : '')
const today = () => new Date().toLocaleDateString('sv')   // YYYY-MM-DD, here
const buying = (f) => (r) => isPurchase(r) && f(r)
const forTrips = (f) => ({ ...f, when: (r, at) => !unpicked(r, at) && (f.when || isTrip)(r, at) })
/** A tick and its day, in one group: either changes both (purchase.js). */
const tick = (k, label, day, group) => [
  { k, label, type: 'check', group, when: isPurchase, search: false, edit: (p) => {
    const Edit = typeOf({ type: 'check' }).Edit
    return <Edit {...p} onChange={(v) => p.patch(ticked(k, v))} /> } },
  { k: `${k}On`, label: day, type: 'date', group, when: isPurchase, edit: (p) => {
    const Edit = typeOf({ type: 'date' }).Edit
    return <Edit {...p} onChange={(v) => p.patch(dated(k, v))} /> } },
]
// Photos before words: what it is, and what the inspection saw.
const shots = (k, label) => ({ k, label, type: DATA, search: false, when: isPurchase, edit: (p) => <Photos {...p} hint={tr('rp_shots_hint')} /> })
// The form in three parts (the tags, the kit's own, close the last): a heading each, and its button on the bar (PartButtons).
const PARTS = [['info', tr('rp_part_info')], ['check', tr('rp_part_check')], ['rest', tr('rp_part_rest')]]
// A trip's: what both documents say, then what only one of them does.
const TRIP_PARTS = [['both', tr('rp_part_both')], ['plan', tr('rp_part_plan')], ['report', tr('rp_part_report')], PARTS[2]]
// the document each part is for (a backend form), on its heading
const FORMS = { plan: ['trip_plan', tr('rp_make_plan')], report: ['trip_report', tr('rp_make_report')] }
const part = (k) => ({ k: `part_${k}`, label: [...PARTS, ...TRIP_PARTS].find((p) => p[0] === k)[1], type: 'text', store: false, search: false,
  when: k === 'rest' ? (r) => !isShelf(r) : PARTS.some((p) => p[0] === k) ? isPurchase : isTrip, edit: (p) => <>
    <span className="rp-part" data-part={k} />
    {FORMS[k] && <MakeDocument f={p.rec} ctx={p.ctx} form={FORMS[k][0]} label={FORMS[k][1]} />}
  </> })
const BUY = [
  part('info'),
  { k: 'goods', label: tr('rp_b_goods'), type: 'text', width: 520, placeholder: tr('rp_b_goods_hint'), when: isPurchase },
  { k: 'bundle', label: tr('rp_b_bundle'), type: 'text', width: 380, placeholder: tr('rp_b_bundle_hint'), when: kept, edit: (p) => <Suggest {...p} />,
    col: { w: 90, min: 60, drop: 1000 }, tone: 'dim' },
  shots('goodsPhotos', tr('rp_b_photos')),
  { k: 'how', label: tr('rp_b_how'), type: 'select', options: HOW, when: isPurchase, search: false },
  { k: 'held', label: tr('rp_b_held'), type: 'select', options: HELDS.map((k) => [k, tr(`rp_s_${k}`)]), when: isPurchase, search: false, hint: tr('rp_b_held_hint') },
  { k: 'contract', label: tr('rp_b_contract'), type: 'text', width: 220, placeholder: '2026-B0000', when: buying(byContract) },
  { k: 'contractFrom', label: tr('rp_f_start'), type: 'date', group: tr('rp_g_contract'), when: buying(byContract) },
  { k: 'contractTo', label: tr('rp_f_end'), type: 'date', group: tr('rp_g_contract'), when: buying(byContract) },
  { k: 'site', label: tr('rp_b_site'), type: 'text', width: 380, placeholder: tr('rp_b_site_hint'), when: isPurchase, edit: (p) => <Site {...p} /> },
  { k: 'vendor', label: tr('rp_b_vendor'), type: 'text', width: 380, when: isPurchase, edit: (p) => <Suggest {...p} /> },
  { k: 'contact', label: tr('rp_b_contact'), type: 'text', width: 380, placeholder: tr('rp_b_contact_hint'), when: isPurchase },
  { k: 'quote', label: tr('rp_b_quote'), type: 'text', width: 220, when: isPurchase },
  { k: 'fund', label: tr('rp_b_fund'), type: 'text', width: 380, when: isPurchase, edit: (p) => <Suggest {...p} /> },
  { k: 'price', label: tr('rp_b_price'), type: 'number', group: tr('rp_g_price'), when: isPurchase },
  { k: 'currency', label: tr('rp_b_currency'), type: 'select', options: CURRENCIES, group: tr('rp_g_price'), when: isPurchase, search: false },
  { k: 'vat', label: tr('rp_b_vat'), type: 'number', group: tr('rp_g_price'), when: isPurchase, search: false },
  { k: 'paidKrw', label: tr('rp_b_paid_krw'), type: 'number', when: buying(inWon), search: false, hint: tr('rp_b_paid_krw_hint') },
  { k: 'qty', label: tr('rp_b_qty'), type: 'number', when: isPurchase, search: false },
  { k: 'unitNow', label: tr('rp_b_unit'), type: 'text', store: false, search: false, when: isPurchase,
    edit: ({ rec }) => <span>{unitText(rec) || '·'} <span className="rl-hint">{tr('rp_b_unit_hint')}</span></span> },
  { k: 'incoterms', label: tr('rp_b_incoterms'), type: 'text', width: 90, placeholder: 'FOB', group: tr('rp_g_terms'), when: buying(fromAbroad) },
  { k: 'origin', label: tr('rp_b_origin'), type: 'text', width: 160, group: tr('rp_g_terms'), when: buying(fromAbroad) },
  { k: 'bought', label: tr('rp_b_date'), type: 'date', when: isPurchase },
  { k: 'paidOn', label: tr('rp_b_paid_on'), type: 'date', when: isPurchase },
  { k: 'papers', label: tr('rp_b_papers'), type: 'uploads', when: isPurchase, edit: (p) => <Papers {...p} /> },
  part('check'),
  ...tick('received', tr('rp_b_received'), tr('rp_b_received_on'), tr('rp_g_received')),
  ...tick('inspected', tr('rp_b_inspected'), tr('rp_b_inspected_on'), tr('rp_g_inspected')),
  shots('inspectedPhotos', tr('rp_b_inspected_photos')),
  { k: 'inspectedPapers', label: tr('rp_b_inspected_papers'), type: 'uploads', when: isPurchase, edit: (p) => <Papers {...p} /> },
  { k: 'inspector', label: tr('rp_b_inspector'), type: 'text', person: true, width: 160, group: tr('rp_g_people'), when: isPurchase },
  { k: 'receiver', label: tr('rp_b_receiver'), type: 'text', person: true, width: 160, group: tr('rp_g_people'), when: isPurchase },
  { k: 'place', label: tr('rp_b_place'), type: 'text', width: 380, when: isPurchase, edit: (p) => <Suggest {...p} /> },
  { k: 'dutyFree', label: tr('rp_b_duty_free'), type: 'check', group: tr('rp_g_duty'), when: buying(fromAbroad), search: false },
  { k: 'dutyUntil', label: tr('rp_b_duty'), type: 'date', group: tr('rp_g_duty'), when: buying(fromAbroad), hint: tr('rp_b_duty_hint') },
  part('rest'),
  // anything at all, a whole folder too: every file of the record is seen here, in the folders it came in
  { k: 'docs', label: tr('rp_b_docs'), type: 'uploads', when: () => true, edit: (p) => <Folder {...p} /> },
  { k: 'links', label: tr('rp_b_links'), type: 'list', link: true, width: 280, placeholder: 'https://…', when: kept },
  { k: 'shipping', label: tr('rp_b_shipping'), type: 'number', group: tr('rp_g_costs'), when: isPurchase, search: false },
  { k: 'extra', label: tr('rp_b_extra'), type: 'number', group: tr('rp_g_costs'), when: isPurchase, search: false },
  { k: 'lead', label: tr('rp_b_lead'), type: 'number', when: isPurchase, search: false, hint: tr('rp_b_lead_hint') },
  { k: 'memo', label: tr('rp_b_memo'), type: 'longtext', rows: 2, when: kept },
]
const REST = BUY.findIndex((f) => f.k === 'part_rest')     // a trip's own fields stand before it: its files close it too
// ── the list's columns, the same ones for a trip and a purchase (never in the editor) ──
const untilHint = (r) => (!isPurchase(r) ? '' : tookOf(r) != null ? tr('rp_took', tookOf(r)) : dueOf(r) ? tr('rp_b_due') : '')
const LIST = [
  { k: 'type', label: tr('rp_f_kind'), type: 'text', get: kindText, col: { w: 52, min: 40 },
    cell: (r) => <span className={`rp-kindicon rp-k-${kindOf(r)}`} role="img" aria-label={kindText(r)} title={kindText(r)}><Ico name={KIND_ICONS[kindOf(r)]} size={IC} weight="regular" /></span> },
  { k: 'pic', label: tr('rp_l_pic'), type: 'number', get: (r) => picturesOf(r).length || '', col: { w: 62, min: 44 },
    cell: (r) => { const ps = picturesOf(r); return ps.length ? <Thumb p={ps[0]} n={ps.length} /> : '' } },
  { k: 'name', label: tr('rp_f_title'), type: 'text', get: nameOf, col: { w: 320, min: 140 }, tone: 'ink' },
  { k: 'pieces', label: tr('rp_l_qty'), type: 'number', get: (r) => (isPurchase(r) ? r.qty ?? '' : ''), col: { w: 56, min: 44 } },
  { k: 'state', label: tr('rp_b_state'), type: 'text', get: stateText, col: { w: 122, min: 76 },
    cell: (r) => (stateKey(r) ? <span className={`rp-state rp-s-${stateKey(r)}`}>{stateText(r)}</span> : '·') },
  { k: 'day', label: tr('rp_l_day'), type: 'date', get: dayOf, col: { w: 96, min: 80 }, tone: 'dim' },
  { k: 'until', label: tr('rp_l_until'), type: 'date', get: untilOf, col: { w: 96, min: 80, drop: 900 }, tone: 'dim',
    cell: (r) => <span title={untilHint(r) || undefined}>{untilOf(r) || '·'}</span> },
  { k: 'at', label: tr('rp_l_at'), type: 'text', get: atOf, col: { w: 150, min: 70 } },
  { k: 'cost', label: tr('rp_g_price'), type: 'number', get: (r) => (isPurchase(r) ? r.price : ''), col: { w: 112, min: 70, drop: 800 }, cell: (r) => (isPurchase(r) && priceText(r)) || '·' },
  { k: 'unit', label: tr('rp_b_unit'), type: 'number', get: (r) => (isPurchase(r) ? unitOf(r) ?? '' : ''), col: { w: 100, min: 70, drop: 1000 },
    cell: (r) => (isPurchase(r) && unitText(r) ? <span title={tr('rp_n_pieces', r.qty)}>{unitText(r)}</span> : '·') },
].map((f) => ({ ...f, edit: false, search: false }))
// every label lit but these (the owner's choice)
const BUY_PLAIN = new Set(['held', 'shipping', 'extra', 'lead', 'memo'])
const BUY_NEEDS = BUY.map((f) => f.k).filter((k) => !BUY_PLAIN.has(k) && !k.startsWith('part_'))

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
  { k: 'who', label: tr('rp_c_who'), w: 100, person: true },
  { k: 'places', label: tr('rp_c_places'), type: 'lines', wide: true, row: 1, placeholder: tr('rp_places_hint') },
  { k: 'purposes', label: tr('rp_c_purposes'), type: 'lines', wide: true, row: 2 },
]

const lines = (label, rows = 4) => ({ type: 'longtext', rows, placeholder: label })

// ── a trip's fields that only one of its documents has ──
const PLAN = [
  part('plan'),
  { k: 'planOn', label: tr('rp_f_written'), type: 'date', search: false, hint: tr('rp_written_hint') },
  { k: 'needs', label: tr('rp_f_needs'), ...lines(tr('rp_bullets_hint')) },
  { k: 'effects', label: tr('rp_f_effects'), ...lines(tr('rp_bullets_hint')) },
  // where the money comes from, and this year's earlier trips (the annex)
  { k: 'account', label: tr('rp_f_account'), type: 'text', width: 420, placeholder: tr('rp_account_hint') },
  // 소요예산: the backend (values.py budget) works out the sums; what is empty stays the form's own blank
  { k: 'bFare', label: tr('rp_m_fare'), type: 'number', search: false },
  { k: 'bFee', label: tr('rp_m_fee'), type: 'number', search: false },
  { k: 'bInsure', label: tr('rp_m_insure'), type: 'number', search: false },
  { k: 'bPerDay', label: tr('rp_m_per'), type: 'number', search: false },
  { k: 'bMealDay', label: tr('rp_m_meal'), type: 'number', search: false },
  { k: 'bMealCut', label: tr('rp_m_cut'), type: 'number', search: false },
  { k: 'bMealNote', label: tr('rp_m_note'), type: 'text', width: 420, placeholder: tr('rp_m_note_hint') },
  { k: 'bRate', label: tr('rp_m_rate'), type: 'number', search: false },
  { k: 'bLodging', label: tr('rp_m_lodging'), type: 'number', search: false, hint: tr('rp_m_hint') },
  { k: 'bGrade', label: tr('rp_m_grade'), type: 'text', width: 60, placeholder: '나' },
  { k: 'prior', label: tr('rp_f_prior'), type: DATA, search: false,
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
]
const REPORT = [
  part('report'),
  { k: 'reportOn', label: tr('rp_f_written'), type: 'date', search: false, hint: tr('rp_written_hint') },
  { k: 'nature', label: tr('rp_f_nature'), type: 'select', options: NATURES, default: NATURES[0] },
  // flights, the activity, photos, what came of it
  { k: 'flightOut', label: tr('rp_f_flight_out'), type: 'text', width: 180, group: tr('rp_g_out'), placeholder: '대한항공 KE2101' },
  { k: 'mileOut', label: tr('rp_f_mile'), type: 'text', width: 80, group: tr('rp_g_out') },
  { k: 'mileNoteOut', label: tr('rp_f_mile_note'), type: 'text', width: 80, group: tr('rp_g_out') },
  { k: 'flightIn', label: tr('rp_f_flight_in'), type: 'text', width: 180, group: tr('rp_g_in') },
  { k: 'mileIn', label: tr('rp_f_mile'), type: 'text', width: 80, group: tr('rp_g_in') },
  { k: 'mileNoteIn', label: tr('rp_f_mile_note'), type: 'text', width: 80, group: tr('rp_g_in') },
  { k: 'actTitle', label: tr('rp_f_act_title'), type: 'text', width: 520, placeholder: tr('rp_act_title_hint') },
  { k: 'actPurpose', label: tr('rp_f_act_purpose'), type: 'text', width: 520, placeholder: tr('rp_act_purpose_hint') },
  { k: 'actVisit', label: tr('rp_f_act_visit'), type: 'text', width: 520, placeholder: tr('rp_visit_hint'),
    edit: (p) => <Suggest {...p} /> },
  { k: 'actLines', label: tr('rp_f_act_lines'), ...lines(tr('rp_bullets_hint'), 8) },
  { k: 'photos', label: tr('rp_f_photos'), type: DATA, search: false, edit: (p) => <Photos {...p} /> },
  { k: 'insights', label: tr('rp_f_insights'), ...lines(tr('rp_insights_hint'), 6) },
  { k: 'remarks', label: tr('rp_f_remarks'), type: 'text', width: 520, default: '-' },
]

const OPTIONAL = new Set(['planOn', 'reportOn', ...PLAN.map((f) => f.k).filter((k) => /^b[A-Z]/.test(k)), 'stage', 'copyTrip', 'oldPlan', 'made', 'activity', 'actTitle', 'actPurpose', 'flightOut', 'mileOut', 'mileNoteOut', 'flightIn', 'mileIn', 'mileNoteIn', 'tags'])
const REQUIRED_COLOR = 'var(--rk-brand, #1f3d30)'   // the service's own colour (its manifest's)
let needed = []

const def = {
  name: 'paperwork', title: tr('rp_title'), unit: tr('rp_unit'), key: 'rp',
  item: {
    key: 'reports', noun: tr('rp_noun'), allLabel: tr('rp_all'),
    // no 등록: a new one saves itself once something is typed
    autoCreate: true,
    // no clone: 다른 보고서 불러오기 fills this one instead
    clone: false,
    // what the document needs, its label lit (the rest — flights, the activity link, tags — may stay empty)
    applies: (r) => ({ color: REQUIRED_COLOR, fields: isPurchase(r) ? BUY_NEEDS : isShelf(r) ? ['title', 'docs'] : needed }),
    label: (r) => nameOf(r) || tr('rp_noun'),
    order: { k: 'day', dir: -1 },
    numbered: false,        // no # column
    // what a new one starts with: who wrote the last one
    fill: (r, doc) => {
      if (isPurchase(r)) return { ...r, currency: r.currency || 'KRW' }
      if (isShelf(r)) return r
      const last = (doc?.reports || []).filter((x) => x.id !== r.id && x.traveller).sort((a, b) => String(b.start).localeCompare(String(a.start)))[0]
      const lastPaid = (doc?.reports || []).filter((x) => x.id !== r.id && isTrip(x) && x.account).sort((a, b) => String(b.start).localeCompare(String(a.start)))[0]
      return {
        ...r, kind: r.kind || 'trip',
        traveller: r.traveller || last?.traveller || '', position: r.position || last?.position || '',
        // the account the last trip was paid from (the code keeps none of its own)
        account: r.account || lastPaid?.account || '',
        nature: r.nature || NATURES[0], remarks: r.remarks || '-',
      }
    },
    // the kind first, as a note's bar has its mode; a new one with none yet is asked below (PickKind)
    actions: (f, setF, ctx) => (!f.kind && !f.id ? null : <>
      <KindSelect kinds={KINDS} value={kindOf(f)} onPick={(k) => {
        const as = { kind: k, ...(k === 'purchase' && !f.currency ? { currency: 'KRW' } : {}) }
        // not a record yet: opened again as that kind, as PickKind does, or the pick alone would save an empty one
        if (f.id) setF((s) => ({ ...s, ...as })); else ctx.openItem(null, null, as)
      }} />
      {isShelf(f) ? null : <PartButtons parts={isPurchase(f) ? PARTS : TRIP_PARTS} />}
    </>),
    fields: [
      { k: 'kind', label: tr('rp_f_kind'), type: 'select', options: KINDS, default: '', search: false, when: unpicked, edit: (p) => (
        <PickKind kinds={KINDS.map(([k, l]) => [k, l, KIND_HINTS[k]])} onPick={(k) => p.ctx.openItem(null, null, { kind: k, ...(k === 'purchase' ? { currency: 'KRW' } : {}) })} />) },
      ...LIST,
      ...[
      part('both'),
      { k: 'stage', label: tr('rp_b_state'), type: 'select', options: [['', tr('rp_s_writing')], ...STAGES.map((k) => [k, tr(`rp_s_${k}`)])], search: false },
      { k: 'copyTrip', label: tr('rp_f_copy_trip'), type: 'text', store: false, search: false, edit: (p) => <OtherTrip {...p} skip={[...REPORT.map((f) => f.k), 'docs']} /> },
      { k: 'oldPlan', label: tr('rp_f_old_plan'), type: 'text', store: false, search: false,
        when: (r, at) => isTrip(r) && !!planOf(r, at?.doc?.reports), edit: (p) => <OldPlan {...p} /> },
      // the activity (in Activities) this trip is; it lists its reports in turn
      { k: 'activity', label: tr('rp_f_activity'), type: 'ref', search: false,
        to: { svc: 'activities', item: 'activities', label: (a) => `${a.start || ''} ${a.name || ''}`.trim() },
        edit: (p) => <ActivityRef {...p} /> },
      { k: 'title', label: tr('rp_f_title'), type: 'text', width: 520, when: (r) => isTrip(r) || isShelf(r), placeholder: tr('rp_title_hint'), edit: (p) => {
        const Edit = typeOf({ type: 'text' }).Edit
        return <Edit {...p} field={isShelf(p.rec) ? { ...p.field, placeholder: '' } : p.field} /> } },
      ...BUY.slice(0, REST),
      { k: 'start', label: tr('rp_f_start'), type: 'date', group: tr('rp_g_period') },
      { k: 'end', label: tr('rp_f_end'), type: 'date', group: tr('rp_g_period') },
      { k: 'country', label: tr('rp_f_country'), type: 'text', width: 120, group: tr('rp_g_visit') },
      { k: 'institution', label: tr('rp_f_institution'), type: 'text', width: 260, group: tr('rp_g_visit') },
      { k: 'traveller', label: tr('rp_f_traveller'), type: 'text', person: true, width: 120, group: tr('rp_g_who'), col: { w: 70, min: 50, drop: 1000 }, tone: 'dim' },
      { k: 'position', label: tr('rp_f_position'), type: 'text', width: 260, group: tr('rp_g_who') },
      { k: 'purposes', label: tr('rp_f_purposes'), type: 'list', width: 520, edit: (p) => <TextRows {...p} /> },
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
      ...PLAN,
      ...REPORT,
      ...BUY.slice(REST),
      // the list's column: when the record was made
      { k: 'made', label: tr('rp_f_made'), type: 'date', get: (r) => String(r.createdAt || '').slice(0, 10), edit: false,
        col: { w: 92, min: 80 }, tone: 'dim' },
      ].map(forTrips),
    ],
  },
  classes: [],
}
needed = def.item.fields.map((f) => f.k).filter((k) => !OPTIONAL.has(k) && !k.startsWith('part_') && ![...LIST, ...BUY].some((b) => b.k === k))
export default def
