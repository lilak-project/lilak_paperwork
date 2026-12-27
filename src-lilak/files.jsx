import './strings.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { tr } from 'lilak-ui/i18n.jsx'
import Select from 'lilak-ui/components/Select.jsx'
import { PORTAL_BASE, uploadUrl, uploadFile, IconButton, RackFileBrowser } from 'racklist'
import { otherSide } from 'racklist/browse.jsx'
import { shrink, PAPER_MAX } from './parts.jsx'
import { MANY, filesIn, shelfOf, paperOf, nameOf, isImage, isShelf, isTrip, moved, webAddress } from './purchase.js'
import { Ico } from 'racklist/iconbutton.jsx'

/**
 * Files as a folder: a record's own, in the editor (Folder: drop a whole folder on it, it keeps its
 * folders; of more than MANY files the first ones, and a button to an editor tab with all, RecFiles), and every record's
 * at once, in a tab (AllFiles). Found by name, or by what kind of paper
 * each is (purchase.js paperOf); shown right here, so Finder stays shut. The pane itself is rack's
 * (racklist/filelist.jsx).
 */
const KINDS = ['quote', 'contract', 'statement', 'inspection', 'reason', 'invoice', 'spec', 'catalog', 'drawing', 'photo', 'other']   // as a purchase goes
const SHOWN = /\.(pdf|png|jpe?g|gif|webp|txt|md|csv|json|log|mp4|mov|webm)$/i
const TURNED = /\.(hwpx?|docx?|rtf)$/i          // the backend makes these a page (main.py view)
const srcOf = (f) => (SHOWN.test(f.name) ? uploadUrl(f) : TURNED.test(f.name) ? `${PORTAL_BASE}/api/view/${f.id}/${encodeURIComponent(f.name)}` : '')

const kinds = { order: KINDS, of: (e) => paperOf(e.f), name: (k) => tr(`rp_pk_${k}`) }
/** rack's file pane over files put up here. `files`: purchase.js filesIn. */
const Browser = (p) => <RackFileBrowser view={(e) => srcOf(e.f)} get={(e) => uploadUrl(e.f, true)} kinds={kinds} {...p} />

/** What was dropped, folders opened: [file, its folder]. */
async function dropped(items) {
  const out = []
  const walk = async (entry, dir) => {
    if (entry.name.startsWith('.')) return          // .DS_Store and the like
    if (entry.isFile) { out.push([await new Promise((ok, no) => entry.file(ok, no)), dir]); return }
    const reader = entry.createReader(), inside = dir ? `${dir}/${entry.name}` : entry.name
    for (;;) {                                      // a reader answers a hundred at a time
      const got = await new Promise((ok, no) => reader.readEntries(ok, no))
      if (!got.length) break
      for (const e of got) await walk(e, inside)
    }
  }
  // taken before the first await: the list is emptied once the event is over
  const entries = [...items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean)
  for (const e of entries) await walk(e, '')
  return out
}

/** The fields a file of this record may be moved to: [field, name, photos only]. */
const placesOf = (rec) => (isShelf(rec) ? [] : isTrip(rec) ? [['photos', tr('rp_f_photos'), true], ['docs', tr('rp_b_docs_rest')]] : [
  ['goodsPhotos', tr('rp_b_photos'), true], ['papers', tr('rp_b_papers')],
  ['inspectedPhotos', tr('rp_b_inspected_photos'), true], ['inspectedPapers', tr('rp_b_inspected_papers')], ['docs', tr('rp_b_docs_rest')]])

/** What may be done to a file of a record: its kind, the field it is in, taking it out. */
function FileTools({ e, shut, rec, patch }) {
  const change = (next) => patch({ [e.field]: next(rec[e.field] || []) })
  const places = placesOf(rec)
  return (
    <>
      <Select className="rl-in" value={paperOf(e.f)} aria-label={tr('rp_files_kind')} title={tr('rp_files_kind')}
        onChange={(x) => { const paper = x.target.value; change((l) => l.map((f) => (f.id === e.f.id ? { ...f, paper } : f))) }}>
        {KINDS.map((k) => <option key={k} value={k}>{tr(`rp_pk_${k}`)}</option>)}
      </Select>
      {places.length > 0 && <Select className="rl-in" value={e.field} aria-label={tr('rp_files_in')} title={tr('rp_files_in')}
        onChange={(x) => x.target.value !== e.field && patch(moved(rec, e.field, x.target.value, e.f.id))}>
        {places.filter(([k, , photo]) => k === e.field || !photo || isImage(e.f)).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </Select>}
      <IconButton icon="trash" className="rl-danger" title={tr('rp_remove_paper')}
        onClick={() => { shut(); change((l) => l.filter((f) => f.id !== e.f.id)) }} />
    </>
  )
}

const forms = new Map()         // record id → { rec, patch } of its open editor

/** The editor tab of one record's files. A change goes through the record's own form while that is open
 *  (it saves the whole record: a change made beside it would be saved over), else straight to the document. */
export function RecFiles({ tab, api }) {
  const rec = (api.doc?.reports || []).find((r) => r.id === tab.who)
  const entries = useMemo(() => filesIn(rec), [rec])
  if (!rec) return <p className="rl-msg">{tr('rp_files_none')}</p>
  const now = () => forms.get(rec.id)?.rec || rec
  const patch = (o) => (forms.has(rec.id) ? forms.get(rec.id).patch(o)
    : api.commit({ reports: api.doc.reports.map((r) => (r.id === rec.id ? { ...r, ...o, updatedAt: new Date().toISOString() } : r)) }))
  return <Browser files={entries} top={nameOf(rec)} tools={(e, shut) => <FileTools e={e} shut={shut} rec={now()} patch={patch} />} />
}

/** A record's folder, in its editor: whatever is dropped goes to `field`; every file of the record is seen. */
export function Folder({ value, onChange, ctx, rec, patch, field = 'docs' }) {
  const pick = useRef(null), pickDir = useRef(null)
  const [busy, setBusy] = useState(0)
  const [over, setOver] = useState(false)
  const now = useRef([])       // as in Papers: what was taken out meanwhile stays out
  now.current = Array.isArray(value) ? value : []
  const entries = useMemo(() => filesIn(rec), [rec])
  useEffect(() => {
    if (!rec?.id) return undefined
    forms.set(rec.id, { rec, patch })
    return () => forms.delete(rec.id)
  })
  const apart = entries.length > MANY && rec?.id && ctx.openEdit      // framed alone it has no tabs: here, then
  const add = async (list) => {
    const files = list.filter(([f]) => !f.name.startsWith('.'))
    const failed = []
    setBusy(files.length)
    for (const [f, dir] of files) {
      try {
        // A photo is made smaller; a picture this browser cannot read, a drawing, a screenshot goes up as it is.
        const small = f.type === 'image/jpeg' ? await shrink(f, PAPER_MAX).catch(() => null) : null
        const up = await uploadFile(small ? new File([small.blob], f.name, { type: 'image/jpeg' }) : f)
        now.current = [...now.current, { ...up, made: new Date(f.lastModified).toISOString(), ...(dir ? { dir: dir.normalize('NFC') } : {}) }]
        onChange(now.current)
      } catch (err) { failed.push(`${f.name} (${err.message || err})`) }
      setBusy((n) => n - 1)
    }
    if (failed.length) ctx.say?.(tr('rp_files_failed', failed.length, failed.join(', ')))
  }
  const drop = (e) => {
    e.preventDefault(); setOver(false)
    // a link dragged here from another tab goes with the links (it would be lost among files)
    const at = !e.dataTransfer.files.length && webAddress(e.dataTransfer.getData('text/uri-list').split(/\r?\n/).find((l) => l && !l.startsWith('#')))
    if (at) patch({ links: [...new Set([...(rec?.links || []), at])] })
    else if (!busy) dropped(e.dataTransfer.items).then(add).catch((err) => ctx.say?.(String(err.message || err)))
  }
  const picked = (e) => { add([...e.target.files].map((f) => [f, f.webkitRelativePath.split('/').slice(0, -1).join('/')])); e.target.value = '' }
  return (
    <div className="rl-up rp-papers">
      <button type="button" className={`rp-drop${over ? ' rp-over' : ''}`} disabled={busy > 0} onClick={() => pick.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <b>{busy > 0 ? tr('rp_photo_busy', busy) : tr('rp_paper_drop')}</b>
        <span className="rl-hint">{tr('rp_docs_hint')}</span>
      </button>
      <div className="rp-parts">
        <button type="button" className="rl-btn" disabled={busy > 0} onClick={() => pickDir.current?.click()}>{tr('rp_pick_folder')}</button>
      </div>
      <input ref={pick} type="file" multiple hidden onChange={picked} />
      <input ref={pickDir} type="file" webkitdirectory="" multiple hidden onChange={picked} />
      {entries.length > 0 && <div className={`rp-folder${apart ? ' rp-first' : ''}`}>
        <Browser files={apart ? filesIn(rec, '', true).slice(0, MANY) : entries} top={nameOf(rec)} tools={(e, shut) => <FileTools e={e} shut={shut} rec={rec} patch={patch} />} />
      </div>}
      {apart && <button type="button" className="rl-btn rp-more" onClick={(e) => ctx.openEdit({ id: `files:${rec.id}`, kind: 'files', who: rec.id,
        label: `📁 ${nameOf(rec)}`, col: otherSide(e.currentTarget) })}>{tr('rp_files_n', entries.length)}<span aria-hidden="true"><Ico name="arrow-right" /></span></button>}
    </div>
  )
}

/** The tab: every record's files, each in the folder of its bundle and its name. */
export function AllFiles({ api }) {
  const entries = useMemo(() => (api.doc?.reports || []).flatMap((r) =>
    filesIn(r, `${isTrip(r) ? `${tr('rp_kind_trip')}/` : ''}${shelfOf(r, tr('rp_files_unnamed'))}`)), [api.doc])
  return <Browser files={entries} top={tr('rp_files')} tools={(e) => (
    <button type="button" className="rl-btn" onClick={() => api.openItem(e.rec.id, e.rec)}>{tr('rp_files_of')}</button>)} />
}
