import { useState } from 'react'
import { useLang } from '../i18n'
import { backendOn } from '../backend'
import { branchName } from './store'
import { reportPdf } from './remote'
import { useS } from './strings'
import { Card, I } from './ui'

/* Reports (owner, 2026-12-02: "can i see the monthly report that you sent on 1/12 to the owner?" → a Download report
 * button): the same weekly and monthly PDFs the owner gets on WhatsApp, built again from the orders by the server
 * (edge function report-pdf) for the branch shown. Managers only; the owner's sign-in has every branch. Months and
 * weeks start from the site's first full ones (it went live on 23 Oct 2026). */
const FIRST_MONTH = Date.UTC(2026, 9, 1) // October 2026 (from 23 Oct)
const FIRST_WEEK_END = Date.UTC(2026, 9, 31) // Saturday 31 Oct: the week of 24 to 30 Oct
const DAY = 24 * 3600e3
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
const iraqToday = () => { const n = new Date(Date.now() + 3 * 3600e3); return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()) }

export function Reports({ branch }: { branch: string }) {
  const s = useS()
  const { lang } = useLang()
  const loc = lang === 'ar' ? 'ar-IQ-u-nu-latn' : lang === 'ku' ? 'ckb-IQ-u-nu-latn' : 'en-GB'
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState<{ key: string; ok: boolean; text: string } | null>(null)
  const today = iraqToday()
  // finished months, newest first: each is asked for with `end` = the 1st of the month after
  const months: { key: string; label: string; end: string }[] = []
  for (let d = new Date(today); ; ) {
    const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)
    if (from < FIRST_MONTH) break
    months.push({ key: 'm' + iso(from), label: new Date(from).toLocaleDateString(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' }), end: iso(end) })
    d = new Date(from)
  }
  // finished Saturday-to-Friday weeks, newest first: `end` = the Saturday after
  const weeks: { key: string; label: string; end: string }[] = []
  const lastSat = today - ((new Date(today).getUTCDay() + 1) % 7) * DAY
  const day = (t: number) => new Date(t).toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  for (let end = lastSat; end >= FIRST_WEEK_END && weeks.length < 12; end -= 7 * DAY) weeks.push({ key: 'w' + iso(end), label: `${day(end - 7 * DAY)} – ${day(end - DAY)}`, end: iso(end) })

  const get = async (kind: 'monthly' | 'weekly', end: string, key: string) => {
    setBusy(key); setNote(null)
    const r = await reportPdf(kind, end, branch)
    setBusy('')
    if (!r.ok || !r.pdf) { setNote({ key, ok: false, text: r.reason === 'not_manager' ? s('repNotManager') : s('repPdfFailed') }); return }
    const bytes = Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
    a.download = r.file ?? `Mars ${kind} report.pdf`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  const list = (kind: 'monthly' | 'weekly', rows: { key: string; label: string; end: string }[]) => (
    <ul className="rep-list">
      {rows.map((r) => (
        <li key={r.key}>
          <span>{r.label}</span>
          <button type="button" className="d-btn outline" disabled={!!busy || !backendOn} onClick={() => void get(kind, r.end, r.key)}>
            <I.download />{busy === r.key ? s('repBusy') : s('repDownload')}
          </button>
          {note?.key === r.key && <small className={'d-hint' + (note.ok ? '' : ' bad')} role="status">{note.text}</small>}
        </li>
      ))}
    </ul>
  )
  return (
    <div className="rep">
      <p className="d-lead">{s('repLead', { branch: branchName(branch) })}</p>
      <Card title={s('repMonthly')}>{months.length ? list('monthly', months) : <p className="d-hint">{s('repNone')}</p>}</Card>
      <Card title={s('repWeekly')}>{weeks.length ? list('weekly', weeks) : <p className="d-hint">{s('repNone')}</p>}</Card>
    </div>
  )
}
