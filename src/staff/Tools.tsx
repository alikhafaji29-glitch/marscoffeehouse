import { useEffect, useState } from 'react'
import { RIGHTS, STAFF_ROLES, branchName, roleCan, settingsFor, update, useStaff } from './store'
import type { CourierShare, Driver, Right, Settings, Shop, StaffRole } from './store'
import type { SKey } from './strings'
import { parsePlace } from './routes'
import { useLang } from '../i18n'
import type { Lang } from '../i18n'
import { sIn, useS } from './strings'
import { backendOn } from '../backend'
import { staffAdmin, useRemote } from './remote'
import type { StaffAccount } from './remote'
import { LEAD_MIN } from '../orders'
import { Card, Field, I, Switch } from './ui'
import { L3Fields } from './Events'

/* Tools, after the live panel's order settings: how a finished order reaches the staff, and which of Delivery /
 * Pickup the customer is offered at checkout. Per branch; saved as soon as it is changed. */
export function Tools({ roles = true }: { roles?: boolean }) {
  const s = useS()
  const data = useStaff()
  const set = settingsFor(data.branch)
  const patch = (p: Partial<Settings>) => update((st) => ({ settings: { ...st.settings, [st.branch]: { ...settingsFor(st.branch), ...p } } }))
  return (
    <div className="d-narrow">
      <p className="d-lead">{s('toolsLead', { branch: branchName(data.branch) })}</p>
      {roles && <RolesCard />}
      <StaffAccounts />
      {/* stop taking orders for a while, with an apology (owner, 2026-10-26); the database refuses new orders too */}
      <Card title={s('pauseTitle')} sub={s('pauseSub')} className={set.paused ? 'd-paused' : ''}>
        <div className="d-switch-row">
          <span className="d-row-icon"><I.store /></span>
          <div><b>{set.paused ? s('pauseOn') : s('pauseOff')}</b><small>{set.paused ? s('pauseOnHint') : s('pauseOffHint')}</small></div>
          <Switch on={!!set.paused} onChange={(v) => patch({ paused: v })} label={s('pauseTitle')} />
        </div>
        <div className="d-pause-msg">
          {/* the boxes start with the default apology (owner, 2026-10-26: "with these messages as default") */}
          <L3Fields label={s('pauseMsg')} value={set.pauseMsg ?? PAUSE_DEFAULT} onChange={(pauseMsg) => patch({ pauseMsg })} area rows={4} />
          <p className="d-hint">{s('pauseMsgHint')}</p>
        </div>
      </Card>
      {/* the number customers call (owner, 2026-10-27): filled into the automated WhatsApp location request; it also gets
          the alert for an order nobody started in 10 minutes (owner, 2026-10-30: "will be sent to the branch's phone") */}
      <Card title={s('branchPhone')} sub={s('branchPhoneSub')}>
        <Field label={s('branchPhone')}>
          <input type="tel" inputMode="tel" dir="ltr" value={set.phone ?? ''} placeholder="0750 000 0000" onChange={(e) => patch({ phone: e.target.value.replace(/[^\d+ ]/g, '').slice(0, 20) })} />
        </Field>
      </Card>
      <Shops />
      <Card title={s('reachTitle')} sub={s('reachSub')}>
        <div className="d-seg big" role="radiogroup" aria-label={s('reachTitle')}>
          <button type="button" role="radio" aria-checked={set.reach === 'whatsapp'} className={set.reach === 'whatsapp' ? 'on' : ''} onClick={() => patch({ reach: 'whatsapp' })}><I.whatsapp />{s('reachWhatsapp')}</button>
          <button type="button" role="radio" aria-checked={set.reach === 'dashboard'} className={set.reach === 'dashboard' ? 'on' : ''} onClick={() => patch({ reach: 'dashboard' })}><I.cashier />{s('reachDashboard')}</button>
        </div>
        <p className="d-hint">{set.reach === 'whatsapp' ? s('reachWhatsappHint') : s('reachDashboardHint')}</p>
        {set.reach === 'whatsapp' && (
          <Field label={s('whatsappNumber')} hint={s('whatsappNumberHint')}>
            <input type="tel" inputMode="tel" dir="ltr" value={set.whatsapp} onChange={(e) => patch({ whatsapp: e.target.value.replace(/[^\d+ ]/g, '') })} placeholder="+964 750 000 0000" />
          </Field>
        )}
      </Card>
      <Card title={s('fulfilTitle')} sub={s('fulfilSub')}>
        <div className="d-switch-row line">
          <span className="d-row-icon"><I.bike /></span>
          <div><b>{s('delivery')}</b><small>{s('deliveryHint')}</small></div>
          <Switch on={set.delivery} onChange={(v) => patch({ delivery: v })} label={s('delivery')} disabled={set.delivery && !set.pickup} />
        </div>
        <div className="d-switch-row line">
          <span className="d-row-icon"><I.store /></span>
          <div><b>{s('pickup')}</b><small>{s('pickupHint')}</small></div>
          <Switch on={set.pickup} onChange={(v) => patch({ pickup: v })} label={s('pickup')} disabled={set.pickup && !set.delivery} />
        </div>
        <p className="d-hint">{s('fulfilOne')}</p>
      </Card>
      <Drivers />
      <Card title={s('leadTitle')} sub={s('leadSub')}>
        <div className="d-seg" role="radiogroup" aria-label={s('leadTitle')}>
          {[10, 15, 20, 30].map((n) => <button key={n} type="button" role="radio" aria-checked={(set.lead ?? LEAD_MIN) === n} className={(set.lead ?? LEAD_MIN) === n ? 'on' : ''} onClick={() => patch({ lead: n })}>{s('leadMin', { n })}</button>)}
        </div>
      </Card>
      <p className="demo-note">{s(backendOn ? 'savedAutoDrivers' : 'savedAuto')}</p>
    </div>
  )
}

const PAUSE_DEFAULT = { en: sIn('en', 'pausedDefault'), ar: sIn('ar', 'pausedDefault'), ku: sIn('ku', 'pausedDefault') }
const LANGS: [Lang, string][] = [['en', 'English'], ['ar', 'العربية'], ['ku', 'کوردی']]

/* Delivery drivers, each with the language their WhatsApp message goes in (owner, 2026-10-25: "make it per driver,
 * and put a save button"). Edited as a draft and stored only on Save, unlike the rest of Tools. */
function Drivers() {
  const s = useS()
  const { lang } = useLang()
  const data = useStaff()
  const saved = settingsFor(data.branch).drivers ?? []
  const [draft, setDraft] = useState<Driver[]>(saved)
  const [done, setDone] = useState(false)
  // another branch chosen, or the database's copy arrived: start again from what is stored
  const key = data.branch + JSON.stringify(saved)
  useEffect(() => { setDraft(saved) }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const edit = (i: number, p: Partial<Driver>) => { setDone(false); setDraft(draft.map((x, j) => (j === i ? { ...x, ...p } : x))) }
  const save = () => {
    update((st) => ({ settings: { ...st.settings, [st.branch]: { ...settingsFor(st.branch), drivers: draft } } }))
    setDone(true)
  }
  return (
    <Card title={s('driversTitle')} sub={s('driversSub')}>
      {draft.map((d, i) => (
        <div key={i} className="d-driver">
          <Field label={s('driverName')}><input value={d.name} maxLength={40} onChange={(e) => edit(i, { name: e.target.value })} /></Field>
          <Field label={s('driverPhone')}><input type="tel" inputMode="tel" dir="ltr" value={d.phone} placeholder="0750 000 0000" onChange={(e) => edit(i, { phone: e.target.value.replace(/[^\d+ ]/g, '') })} /></Field>
          <Field label={s('driverLang')}>
            <select value={d.lang ?? lang} onChange={(e) => edit(i, { lang: e.target.value as Lang })}>
              {LANGS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
            </select>
          </Field>
          {/* the pin, or links that can be forwarded to the company's own drivers (owner, 2026-11-06) */}
          <Field label={s('driverLinks')}>
            <select value={d.links ?? ''} onChange={(e) => edit(i, { links: (e.target.value || undefined) as Driver['links'] })}>
              <option value="">{s('linksPin')}</option>
              <option value="both">{s('linksBoth')}</option>
              <option value="google">{s('linksGoogle')}</option>
              <option value="waze">{s('linksWaze')}</option>
            </select>
          </Field>
          {/* what the company keeps of each delivered order, for the Deliveries report (owner, 2026-10-28) */}
          <Field label={s('shareKind')}>
            <select value={d.share?.kind ?? ''} onChange={(e) => edit(i, { share: e.target.value ? { kind: e.target.value as CourierShare['kind'], value: e.target.value === 'fee' ? 0 : d.share?.value ?? 0, ...(e.target.value === 'both' && { pct: d.share?.pct ?? 0 }) } : undefined })}>
              <option value="">{s('shareNone')}</option>
              <option value="fixed">{s('shareFixed')}</option>
              <option value="pct">{s('sharePct')}</option>
              <option value="both">{s('shareBoth')}</option>
              <option value="fee">{s('shareFee')}</option>
            </select>
          </Field>
          {d.share && d.share.kind !== 'fee' && (
            <Field label={d.share.kind === 'pct' ? s('shareValuePct') : s('shareValueIqd')}>
              <input dir="ltr" inputMode="numeric" value={d.share.value || ''} placeholder={d.share.kind === 'pct' ? '10' : '2000'} onChange={(e) => { const n = Number(e.target.value.replace(/[^\d]/g, '').slice(0, 7)) || 0; edit(i, { share: { ...d.share!, value: d.share!.kind === 'pct' ? Math.min(n, 100) : n } }) }} />
            </Field>
          )}
          {d.share?.kind === 'both' && (
            <Field label={s('shareValuePct')}>
              <input dir="ltr" inputMode="decimal" value={d.share.pct || ''} placeholder="5" onChange={(e) => { const n = Math.min(100, Number(e.target.value.replace(/[^\d.]/g, '').slice(0, 5)) || 0); edit(i, { share: { ...d.share!, pct: n } }) }} />
            </Field>
          )}
          <button type="button" className="d-btn line" onClick={() => { setDone(false); setDraft(draft.filter((_, j) => j !== i)) }}>{s('driverRemove')}</button>
        </div>
      ))}
      {!draft.length && <p className="d-hint">{s('driversNone')}</p>}
      <div className="d-driver-actions">
        <button type="button" className="d-btn" onClick={() => { setDone(false); setDraft([...draft, { name: '', phone: '', lang }]) }}><I.plus />{s('driverAdd')}</button>
        <button type="button" className="d-btn solid" disabled={!dirty} onClick={save}>{s('driversSave')}</button>
        {dirty ? <small className="d-hint">{s('driversUnsaved')}</small> : done && <small className="d-hint" role="status">{s('driversSaved')}</small>}
      </div>
    </Card>
  )
}

/* Where the branch's shops are (owner, 2026-10-27): delivery routes start there. Kirkuk has two; with more than one, the
 * routes window asks which shop the drivers leave from. A Google Maps link or "lat, lng" can be pasted. */
function Shops() {
  const s = useS()
  const data = useStaff()
  const shops = settingsFor(data.branch).shops ?? []
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [finding, setFinding] = useState(-1)
  const save = (next: Shop[]) => update((st) => ({ settings: { ...st.settings, [st.branch]: { ...settingsFor(st.branch), shops: next } } }))
  const edit = (i: number, p: Partial<Shop>) => save(shops.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const place = (i: number, text: string) => {
    setDrafts({ ...drafts, [i]: text })
    const pt = parsePlace(text)
    if (pt) edit(i, pt)
  }
  const here = (i: number) => {
    if (!navigator.geolocation) return
    setFinding(i)
    navigator.geolocation.getCurrentPosition(
      (p) => { setFinding(-1); edit(i, { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }); setDrafts({ ...drafts, [i]: '' }) },
      () => setFinding(-1),
      { enableHighAccuracy: true, timeout: 15000 },
    )
  }
  return (
    <Card title={s('shopsTitle')} sub={s('shopsSub')}>
      {shops.map((sh, i) => {
        const draft = drafts[i]
        const bad = draft !== undefined && draft.trim() !== '' && !parsePlace(draft)
        return (
          <div key={i} className="d-shop">
            <Field label={s('shopName')}><input value={sh.name} maxLength={40} onChange={(e) => edit(i, { name: e.target.value })} /></Field>
            <Field label={s('shopPlace')} hint={bad ? s('shopPlaceBad') : `${sh.lat.toFixed(5)}, ${sh.lng.toFixed(5)}`}>
              <input dir="ltr" value={draft ?? ''} placeholder={`${sh.lat}, ${sh.lng}`} onChange={(e) => place(i, e.target.value)} />
            </Field>
            <div className="d-shop-acts">
              <a className="d-btn text small" href={`https://www.google.com/maps?q=${sh.lat},${sh.lng}`} target="_blank" rel="noreferrer">{s('openInMaps')}</a>
              <button type="button" className="d-btn text small" disabled={finding === i} onClick={() => here(i)}>{finding === i ? s('locFinding') : s('shopHere')}</button>
              <button type="button" className="d-btn text small danger" onClick={() => save(shops.filter((_, j) => j !== i))}>{s('remove')}</button>
            </div>
          </div>
        )
      })}
      {!shops.length && <p className="d-hint">{s('shopsNone')}</p>}
      <button type="button" className="d-btn" onClick={() => save([...shops, { name: branchName(data.branch), lat: 0, lng: 0 }])}><I.plus />{s('shopAdd')}</button>
    </Card>
  )
}

/* What the branch's baristas and supervisors may do besides the orders (owner, 2026-12-13). Saved as it is switched;
 * a dashboard that is open follows within a minute, and the database refuses what is switched off. */
const ROLE_NAME: Record<StaffRole, SKey> = { coordinator: 'roleCoordinator', supervisor: 'roleSupervisor', barista: 'roleBarista' }
const RIGHT_TEXT: Record<Right, [SKey, SKey]> = {
  cancel: ['rightCancel', 'rightCancelSub'], discount: ['rightDiscount', 'rightDiscountSub'], gift: ['rightGift', 'rightGiftSub'],
  stock: ['rightStock', 'rightStockSub'], prices: ['rightPrices', 'rightPricesSub'], menu: ['rightMenu', 'rightMenuSub'],
  events: ['rightEvents', 'rightEventsSub'], offers: ['rightOffers', 'rightOffersSub'], website: ['rightWebsite', 'rightWebsiteSub'], tools: ['rightTools', 'rightToolsSub'],
  analytics: ['rightAnalytics', 'rightAnalyticsSub'], reports: ['rightReports', 'rightReportsSub'], logs: ['rightLogs', 'rightLogsSub'],
}
/* Staff accounts (owner, 2026-12-30): a manager adds a login for their branch here instead of in Supabase. The
 * server makes the login and gives it its role together, and refuses anyone who is not a manager. */
const ACCOUNT_ROLE: Record<StaffAccount['role'], SKey> = { manager: 'roleManager', coordinator: 'roleCoordinator', supervisor: 'roleSupervisor', barista: 'roleBarista' }
const ADD_ERR: Record<string, SKey> = { name: 'staffErrName', email: 'staffErrEmail', password: 'staffErrPassword', exists: 'staffErrExists', not_manager: 'staffErrManager', other_branch: 'staffErrManager' }
function StaffAccounts() {
  const s = useS()
  const data = useStaff()
  const me = useRemote().staff
  const manager = backendOn && me?.role === 'manager'
  const everyBranch = manager && !me?.branch // the owner's kind of login: may also make one like itself
  const [list, setList] = useState<StaffAccount[] | null>(null)
  const [d, setD] = useState({ name: '', email: '', password: '', role: 'barista' as StaffAccount['role'], all: false })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [sure, setSure] = useState('') // the account whose Delete was pressed once (owner, 2026-12-30: "add delete account option")
  const remove = async (a: StaffAccount) => {
    if (!a.id || busy) return
    if (sure !== a.id) { setSure(a.id); return }
    setBusy(true); setMsg(null)
    const r = await staffAdmin({ action: 'remove', branch: data.branch, id: a.id })
    setBusy(false); setSure('')
    if (!r.ok) { setMsg({ ok: false, text: s(r.reason === 'not_manager' || r.reason === 'other_branch' ? 'staffErrManager' : 'staffErrDelete') }); return }
    setList((l) => (l ?? []).filter((x) => x.id !== a.id))
    setMsg({ ok: true, text: s('staffDeleted', { name: a.name || a.email }) })
  }
  const branch = d.all && everyBranch ? null : data.branch
  useEffect(() => {
    if (!manager) return
    let live = true
    setList(null)
    void staffAdmin({ action: 'list', branch: data.branch }).then((r) => { if (live) setList(r.ok && Array.isArray(r.staff) ? r.staff : []) })
    return () => { live = false }
  }, [manager, data.branch])
  if (!manager) return null
  const add = async () => {
    setBusy(true); setMsg(null)
    const r = await staffAdmin({ action: 'add', branch, name: d.name.trim(), email: d.email.trim(), password: d.password, role: branch ? d.role : 'manager' })
    setBusy(false)
    if (!r.ok) { setMsg({ ok: false, text: s(ADD_ERR[r.reason ?? ''] ?? 'staffErrFailed') }); return }
    const made = r.staff as StaffAccount
    if (branch) setList((l) => [...(l ?? []), made])
    setMsg({ ok: true, text: s('staffAdded', { name: made.name, email: made.email }) })
    setD({ name: '', email: '', password: '', role: 'barista', all: false })
  }
  return (
    <Card title={s('staffTitle')} sub={s('staffSub', { branch: branchName(data.branch) })}>
      <ol className="d-site-secs d-staff-list">
        {list === null ? <li className="fixed"><span className="d-hint">…</span></li> : list.map((a) => (
          <li key={a.id ?? a.email} className="fixed">
            <div><b>{a.name || a.email}{a.me ? ` (${s('staffYou')})` : ''}</b><small dir="ltr">{a.email}</small></div>
            <span className="d-hint">{s(ACCOUNT_ROLE[a.role] ?? 'roleManager')}</span>
            {!a.me && a.id && (
              <button type="button" className={'d-btn text small danger' + (sure === a.id ? ' sure' : '')} disabled={busy} onBlur={() => setSure('')} onClick={() => void remove(a)}>
                {sure === a.id ? s('deleteSure') : s('delete')}
              </button>
            )}
          </li>
        ))}
      </ol>
      <h3 className="d-staff-new">{s('staffNew')}</h3>
      <form className="d-form-row" autoComplete="off" onSubmit={(e) => { e.preventDefault(); if (!busy) void add() }}>
        <Field label={s('staffName')}><input value={d.name} maxLength={80} required onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
        <Field label={s('staffEmail')}><input type="email" dir="ltr" autoComplete="off" value={d.email} maxLength={200} required onChange={(e) => setD({ ...d, email: e.target.value })} /></Field>
        <Field label={s('staffPassword')} hint={s('staffPasswordHint')}><input type="password" dir="ltr" autoComplete="new-password" value={d.password} minLength={8} maxLength={72} required onChange={(e) => setD({ ...d, password: e.target.value })} /></Field>
        <Field label={s('staffRole')}>
          <select value={d.all && everyBranch ? 'all' : d.role} onChange={(e) => setD(e.target.value === 'all' ? { ...d, all: true, role: 'manager' } : { ...d, all: false, role: e.target.value as StaffAccount['role'] })}>
            <option value="barista">{s('roleBarista')}</option>
            <option value="supervisor">{s('roleSupervisor')}</option>
            <option value="coordinator">{s('roleCoordinator')}</option>
            <option value="manager">{s('staffManagerOf', { branch: branchName(data.branch) })}</option>
            {everyBranch && <option value="all">{s('staffManagerAll')}</option>}
          </select>
        </Field>
        <button type="submit" className="d-btn solid" disabled={busy}>{busy ? '…' : s('staffAdd')}</button>
      </form>
      {msg && <p className={'d-hint d-staff-msg ' + (msg.ok ? 'ok' : 'bad')} role="status">{msg.text}</p>}
      <p className="d-hint">{s('staffHint')}</p>
    </Card>
  )
}
function RolesCard() {
  const s = useS()
  const data = useStaff()
  const b = data.branch
  const setRight = (role: StaffRole, right: Right, on: boolean) => update((st) => {
    const set = settingsFor(st.branch)
    return { settings: { ...st.settings, [st.branch]: { ...set, roles: { ...set.roles, [role]: { ...set.roles?.[role], [right]: on } } } } }
  })
  return (
    <Card title={s('rolesTitle')} sub={s('rolesSub', { branch: branchName(b) })}>
      {STAFF_ROLES.map((role) => (
        <div key={role} className="d-roles">
          <h3>{s(ROLE_NAME[role])}</h3>
          <ol className="d-site-secs">
            <li className="fixed"><div><b>{s('rightOrders')}</b><small>{s('rightOrdersSub')}</small></div><span className="d-hint">{s('rightAlways')}</span></li>
            {RIGHTS.map((r) => (
              <li key={r} className={roleCan(b, role, r) ? '' : 'off'}>
                <div><b>{s(RIGHT_TEXT[r][0])}</b><small>{s(RIGHT_TEXT[r][1])}</small></div>
                <Switch on={roleCan(b, role, r)} onChange={(v) => setRight(role, r, v)} label={`${s(ROLE_NAME[role])}: ${s(RIGHT_TEXT[r][0])}`} />
              </li>
            ))}
          </ol>
        </div>
      ))}
      <p className="d-hint">{s('rolesHint')}</p>
    </Card>
  )
}
