import { useEffect, useState } from 'react'
import { useLang } from '../i18n'
import { crmCopies, crmCopy, readCrmNote, saveCrmNote } from './remote'
import { branchName } from './store'
import { useS } from './strings'
import { Card, I } from './ui'

/* CRM report (owner's side, 2026-12-23: "seperate crm from smart report"): a page of its own for the customers reports
 * the owner gets on WhatsApp: the manager's notes for the AI analyst, and the kept copies of the reports, daily,
 * evening or weekly as the viewer picks. Managers only; the database checks the same. */

/** the manager's standing note for the AI analyst of the customers reports (owner's side, 2026-12-23: "a way in website
 *  for the owner to put his inputs, so the agent takes it into account"). Managers only; the database checks the same. */
function AiNotes({ branch }: { branch: string }) {
  const s = useS()
  const [note, setNote] = useState<string | null>(null) // null: not read yet, or not readable
  const [was, setWas] = useState('')
  const [at, setAt] = useState<number | null>(null)
  const [state, setState] = useState<'' | 'saving' | 'saved' | 'fail'>('')
  useEffect(() => {
    let on = true
    readCrmNote(branch).then((r) => { if (on && r) { setNote(r.note); setWas(r.note); setAt(r.at) } })
    return () => { on = false }
  }, [branch])
  if (note === null) return null
  const save = async () => {
    setState('saving')
    const t = await saveCrmNote(branch, note)
    if (t === null) return setState('fail')
    setWas(note.trim()); setNote(note.trim()); setAt(t); setState('saved')
  }
  return (
    <Card title={s('crmNoteTitle')} sub={s('crmNoteSub', { branch: branchName(branch as Parameters<typeof branchName>[0]) })} className="sr-notes">
      <textarea rows={4} maxLength={2000} dir="auto" value={note} placeholder={s('crmNoteHolder')} onChange={(e) => { setNote(e.target.value); setState('') }} />
      <div className="d-toolbar start">
        <button type="button" className="d-btn small solid" disabled={state === 'saving' || note.trim() === was} onClick={save}>{s('crmNoteSave')}</button>
        <small className={state === 'fail' ? 'bad' : ''}>{state === 'saved' ? s('crmNoteSaved') : state === 'fail' ? s('crmNoteFail') : at ? s('crmNoteAt', { when: new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }) : ''}</small>
      </div>
      <small className="sr-notes-privacy">{s('crmNotePrivacy')}</small>
    </Card>
  )
}

/* The kept copies of the customers reports the owner was sent on WhatsApp (owner's side, 2026-12-23: "a copy of the
 * daily reports, and a copy of the weekly reports"): the exact PDFs, AI page included, kept since 23 Dec 2026. */
function CrmCopies({ branch }: { branch: string }) {
  const s = useS()
  const { lang } = useLang()
  const loc = lang === 'ar' ? 'ar-IQ-u-nu-latn' : lang === 'ku' ? 'ckb-IQ-u-nu-latn' : 'en-GB'
  const [rows, setRows] = useState<Awaited<ReturnType<typeof crmCopies>> | undefined>(undefined)
  const [busy, setBusy] = useState('')
  const [bad, setBad] = useState('')
  const [kind, setKind] = useState<'daily' | 'evening' | 'weekly'>('daily') // which reports are listed: the viewer picks
  useEffect(() => { let on = true; void crmCopies(branch).then((r) => { if (on) setRows(r) }); return () => { on = false } }, [branch])
  const day = (d: string, span: number) => {
    const t = Date.parse(d + 'T00:00:00Z'), f = (x: number) => new Date(x).toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    return span ? `${f(t)} – ${f(t + span * 24 * 3600e3)}` : f(t)
  }
  const get = async (name: string) => {
    setBusy(name); setBad('')
    const blob = await crmCopy(name)
    setBusy('')
    if (!blob) { setBad(name); return }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  const list = () => {
    const mine = (rows ?? []).filter((r) => r.kind === kind)
    if (rows === undefined) return <p className="d-hint">{s('repBusy')}</p>
    if (rows === null) return <p className="d-hint bad">{s('crmCopiesFail')}</p>
    if (!mine.length) return <p className="d-hint">{s('crmCopiesNone')}</p>
    return (
      <ul className="rep-list">
        {mine.map((r) => (
          <li key={r.name}>
            <span>{day(r.day, kind === 'weekly' ? 7 : 0)}</span>
            <button type="button" className="d-btn outline" disabled={!!busy} onClick={() => void get(r.name)}><I.download />{busy === r.name ? s('repBusy') : s('repDownload')}</button>
            {bad === r.name && <small className="d-hint bad" role="status">{s('repPdfFailed')}</small>}
          </li>
        ))}
      </ul>
    )
  }
  return (
    <Card title={s('crmCopiesTitle')}>
      <p className="d-hint">{s('crmCopiesSub', { branch: branchName(branch) })}</p>
      <div className="d-seg sr-kinds" role="group" aria-label={s('crmCopiesTitle')}>
        {(['daily', 'evening', 'weekly'] as const).map((k) => (
          <button type="button" key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{s(k === 'daily' ? 'crmKindDaily' : k === 'evening' ? 'crmKindEvening' : 'crmKindWeekly')}</button>
        ))}
      </div>
      <p className="d-hint">{s(kind === 'daily' ? 'crmKindDailySub' : kind === 'evening' ? 'crmKindEveningSub' : 'crmKindWeeklySub')}</p>
      {list()}
    </Card>
  )
}

export function CrmReport({ branch }: { branch: string }) {
  return (
    <div className="rep">
      <AiNotes branch={branch} />
      <CrmCopies branch={branch} />
    </div>
  )
}
