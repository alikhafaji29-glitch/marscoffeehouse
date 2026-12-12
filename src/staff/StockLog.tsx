import { useCallback, useEffect, useMemo, useState } from 'react'
import { useStaff } from './store'
import { readStockLog } from './remote'
import type { StockLogRow } from './remote'
import { useS } from './strings'
import { backendOn } from '../backend'
import { Card } from './ui'

/* Stock log (owner, 2026-12-12: asked when items went out of stock and came back; nothing kept it, "Yes, add the
 * log"). The database writes a row each time an item's stock switch changes (supabase/migrations/20261212000400);
 * here each "off" is shown with the "on" that ended it. Nothing exists from before the day the log was added. */
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const dayOf = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d) }
const when = (t?: number) => (t ? new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
type Spell = { key: string; item: string; off?: StockLogRow; on?: StockLogRow }

export function StockLog() {
  const s = useS()
  const branch = useStaff().branch
  const [from, setFrom] = useState(() => dayKey(new Date(Date.now() - 6 * 86400000)))
  const [to, setTo] = useState(() => dayKey(new Date()))
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<StockLogRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(async () => {
    const r = await readStockLog(branch, dayOf(from), new Date(dayOf(to).getTime() + 86400000))
    setFailed(r === null)
    if (r) setRows(r)
  }, [branch, from, to])
  useEffect(() => { setRows(null); void load() }, [load])

  // each "off" with the next "on" of the same item; an "on" with no "off" before it went off before the dates shown
  const spells = useMemo(() => {
    const open = new Map<string, Spell>()
    const out: Spell[] = []
    for (const r of rows ?? []) {
      if (r.went === 'off') { const sp = { key: 'o' + r.id, item: r.item, off: r }; open.set(r.item, sp); out.push(sp) }
      else { const sp = open.get(r.item); if (sp) { sp.on = r; open.delete(r.item) } else out.push({ key: 'n' + r.id, item: r.item, on: r }) }
    }
    return out.reverse()
  }, [rows])
  const dur = (a: number, b: number) => { const m = Math.max(0, Math.round((b - a) / 60000)); const h = Math.floor(m / 60); return h >= 24 ? `${Math.floor(h / 24)} ${s('slDays')} ${h % 24} ${s('slHours')}` : h ? `${h} ${s('slHours')} ${m % 60} ${s('slMin')}` : `${m} ${s('slMin')}` }

  if (!backendOn) return <div className="d-narrow"><p className="d-hint">{s('slDemo')}</p></div>
  const text = q.trim().toLowerCase()
  const shown = spells.filter((sp) => !text || sp.item.toLowerCase().includes(text))
  return (
    <div className="d-narrow">
      <p className="d-lead">{s('slLead')}</p>
      <div className="staff-filter" role="search">
        <label className="staff-filter-date"><span>{s('fFrom')}</span><input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} dir="ltr" /></label>
        <label className="staff-filter-date"><span>{s('fTo')}</span><input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} dir="ltr" /></label>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={s('slSearch')} aria-label={s('slSearch')} />
        <button type="button" className="staff-filter-chip" onClick={() => void load()}>{s('waLogRefresh')}</button>
      </div>
      {failed && <p className="d-error" role="alert">{s('waLogReadErr')}</p>}
      <Card>
        {rows === null ? <p className="d-hint">{s('waLogLoading')}</p>
          : !shown.length ? <p className="d-hint">{s('slNone')}</p>
            : (
              <div className="stock-log-wrap">
                <table className="stock-log">
                  <thead><tr><th>{s('slItem')}</th><th>{s('slOff')}</th><th>{s('slOn')}</th><th>{s('slFor')}</th></tr></thead>
                  <tbody>
                    {shown.map((sp) => (
                      <tr key={sp.key}>
                        <td><b>{sp.item}</b></td>
                        <td>
                          {sp.off ? <><span dir="ltr">{when(sp.off.at)}</span><small>{sp.off.by ?? s('slItself')}{' · '}{sp.off.until ? <>{s('slUntil')} <span dir="ltr">{when(sp.off.until)}</span></> : s('slUntilChanged')}</small></> : <small>{s('slBefore')}</small>}
                        </td>
                        <td>
                          {sp.on ? <><span dir="ltr">{when(sp.on.at)}</span><small>{sp.on.by ?? s('slItself')}</small></> : <span className="stock-log-out">{s('slStillOut')}</span>}
                        </td>
                        <td>{sp.off ? dur(sp.off.at, sp.on ? sp.on.at : Date.now()) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </Card>
    </div>
  )
}
