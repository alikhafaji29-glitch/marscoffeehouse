import { useEffect, useState } from 'react'
import { COTD_DEFAULT, HOME_SECS, branchName, feesFor, homeFor, offersFor, settingsFor, update, useStaff, xmasFor } from './store'
import type { FeeSet, HomeSec, Offer, Settings } from './store'
import type { SKey } from './strings'
import { useS } from './strings'
import { ALL_ITEMS } from '../menu'
import { isSock } from '../shop'
import { FESTIVE_UNTIL } from '../christmas'
import { iqd } from '../account'
import { backendOn } from '../backend'
import { Card, Field, I, Switch } from './ui'
import { ItemPicker } from './Events'

/* Website (owner, 2026-12-12: "we need more control on staff page"): what the site's code used to fix, as the branch's own
 * settings. Fees and free delivery; when the Positive Hours and Christmas slides show; Home's sections (on / off and
 * their order); Mars Shop's items. Per branch, kept with the branch's other settings (in the database for a manager),
 * so customers see a change within a minute. Everything is saved as it is changed, except the fees: an amount half
 * typed must not reach customers, so they wait for Save. */
export function Website() {
  const s = useS()
  const data = useStaff()
  const b = data.branch
  const set = settingsFor(b)
  const patch = (p: Partial<Settings>) => update((st) => ({ settings: { ...st.settings, [st.branch]: { ...settingsFor(st.branch), ...p } } }))
  const offer = offersFor(b).find((o) => o.id === 'positive')
  const patchOffer = (p: Partial<Offer>) => update((st) => ({ offers: { ...st.offers, [st.branch]: offersFor(st.branch).map((o) => (o.id === 'positive' ? { ...o, ...p } : o)) } }))
  const xmas = xmasFor(b)
  const patchXmas = (p: Partial<typeof xmas>) => patch({ xmas: { ...xmasFor(b), ...p } })
  const home = homeFor(b)
  const cotd = set.cotd ?? COTD_DEFAULT
  const secOn = (x: HomeSec) => (x === 'cotd' ? cotd.on : !home.off.includes(x))
  // Coffee of the day keeps its one switch (Offers has it too): no second switch that could disagree with it
  const setSec = (x: HomeSec, on: boolean) => (x === 'cotd' ? patch({ cotd: { ...cotd, on } }) : patch({ home: { order: home.order, off: on ? home.off.filter((y) => y !== x) : [...home.off, x] } }))
  const move = (i: number, d: -1 | 1) => {
    const order = [...home.order]
    const j = i + d
    if (j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    patch({ home: { order, off: home.off } })
  }
  const SEC: Record<HomeSec, [SKey, SKey]> = { events: ['secEvents', 'secEventsHint'], shop: ['secShop', 'secShopHint'], cotd: ['secCotd', 'secCotdHint'], build: ['secBuild', 'secBuildHint'] }
  // Mars Shop: staff's list, else the socks the branch sells (what the site shows until a list is saved)
  const socks = ALL_ITEMS.map((i) => i.name).filter((n, i, l) => isSock(n) && l.indexOf(n) === i)
  const shop = set.shopItems ?? socks
  return (
    <div className="d-narrow">
      <p className="d-lead">{s('siteLead', { branch: branchName(b) })}</p>
      <Fees key={b} />

      <Card title={s('slidesTitle')} sub={s('slidesSub')}>
        {offer && (
          <div className="d-site-slide">
            <div className="d-switch-row">
              <span className="d-row-icon"><I.clock /></span>
              <div><b>{s('slidePositive')}</b><small>{s('slidePositiveHint')}</small></div>
              <Switch on={offer.active} onChange={(v) => patchOffer({ active: v })} label={s('slidePositive')} />
            </div>
            <div className="d-form-row">
              <Field label={s('slideFrom')}><input type="time" dir="ltr" value={offer.start} onChange={(e) => e.target.value && patchOffer({ start: e.target.value })} /></Field>
              <Field label={s('slideTo')}><input type="time" dir="ltr" value={offer.end} onChange={(e) => e.target.value && patchOffer({ end: e.target.value })} /></Field>
            </div>
          </div>
        )}
        <div className="d-site-slide">
          <div className="d-switch-row">
            <span className="d-row-icon"><I.events /></span>
            <div><b>{s('slideXmas')}</b><small>{s('slideXmasHint', { d: FESTIVE_UNTIL })}</small></div>
            <Switch on={xmas.on} onChange={(v) => patchXmas({ on: v })} label={s('slideXmas')} />
          </div>
          <div className="d-form-row">
            <Field label={s('slideFrom')}><input type="time" dir="ltr" value={xmas.start} onChange={(e) => e.target.value && patchXmas({ start: e.target.value })} /></Field>
            <Field label={s('slideTo')} hint={s('slideMidnight')}><input type="time" dir="ltr" value={xmas.end} onChange={(e) => e.target.value && patchXmas({ end: e.target.value })} /></Field>
          </div>
        </div>
        <p className="d-hint">{s('slidesOrder')}</p>
      </Card>

      <Card title={s('homeTitle')} sub={s('homeSub')}>
        <ol className="d-site-secs">
          {home.order.map((x, i) => (
            <li key={x} className={secOn(x) ? '' : 'off'}>
              <span className="d-site-n">{i + 1}</span>
              <div><b>{s(SEC[x][0])}</b><small>{s(SEC[x][1])}</small></div>
              <span className="d-site-move">
                <button type="button" className="d-icon-btn" disabled={i === 0} aria-label={`${s('moveUp')}: ${s(SEC[x][0])}`} title={s('moveUp')} onClick={() => move(i, -1)}><I.chevron dir="up" /></button>
                <button type="button" className="d-icon-btn" disabled={i === HOME_SECS.length - 1} aria-label={`${s('moveDown')}: ${s(SEC[x][0])}`} title={s('moveDown')} onClick={() => move(i, 1)}><I.chevron dir="down" /></button>
              </span>
              <Switch on={secOn(x)} onChange={(v) => setSec(x, v)} label={s(SEC[x][0])} />
            </li>
          ))}
        </ol>
        <p className="d-hint">{s('homeFixed')}</p>
      </Card>

      <Card title={s('shopSetTitle')} sub={s('shopSetSub')}>
        <ItemPicker label={s('shopSetItems')} value={shop} onChange={(v) => patch({ shopItems: v })} />
        <p className="d-hint">{s('shopSetHint')}</p>
        {set.shopItems && <div><button type="button" className="d-btn line" onClick={() => patch({ shopItems: undefined })}>{s('shopSetReset')}</button></div>}
      </Card>
      <p className="demo-note">{s(backendOn ? 'siteSaved' : 'savedAuto')}</p>
    </div>
  )
}

/* The fees, as a draft: stored only on Save */
function Fees() {
  const s = useS()
  const data = useStaff()
  const saved = feesFor(data.branch)
  const [d, setD] = useState<FeeSet>(saved)
  const [done, setDone] = useState(false)
  const key = JSON.stringify(saved)
  useEffect(() => { setD(saved) }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(d) !== key
  const edit = (p: Partial<FeeSet>) => { setDone(false); setD({ ...d, ...p }) }
  const num = (v: string) => Math.max(0, Math.min(1_000_000, Math.round(Number(v) || 0)))
  const save = () => {
    update((st) => ({ settings: { ...st.settings, [st.branch]: { ...settingsFor(st.branch), fees: d } } }))
    setDone(true)
  }
  return (
    <Card title={s('feesTitle')} sub={s('feesSub')}>
      <div className="d-switch-row">
        <span className="d-row-icon"><I.money /></span>
        <div><b>{s('serviceFee')}</b><small>{s('feeServiceHint')}</small></div>
        <Switch on={d.service > 0} onChange={(v) => edit({ service: v ? saved.service || 500 : 0 })} label={s('serviceFee')} />
      </div>
      {d.service > 0 && (
        <Field label={s('feeAmount')}>
          <input type="number" inputMode="numeric" min={0} step={250} dir="ltr" value={d.service} onChange={(e) => edit({ service: num(e.target.value) })} />
        </Field>
      )}
      <div className="d-switch-row line">
        <span className="d-row-icon"><I.bike /></span>
        <div><b>{s('freeDelivery')}</b><small>{s('feeFreeHint')}</small></div>
        <Switch on={d.freeOn} onChange={(v) => edit({ freeOn: v })} label={s('freeDelivery')} />
      </div>
      {d.freeOn && (
        <>
          <Field label={s('feeFreeFrom')}>
            <input type="number" inputMode="numeric" min={0} step={500} dir="ltr" value={d.freeFrom} onChange={(e) => edit({ freeFrom: num(e.target.value) })} />
          </Field>
          <p className="d-form-title">{s('feeScope')}</p>
          <div className="d-seg big" role="radiogroup" aria-label={s('feeScope')}>
            <button type="button" role="radio" aria-checked={d.freeScope === 'all'} className={d.freeScope === 'all' ? 'on' : ''} onClick={() => edit({ freeScope: 'all' })}>{s('feeScopeAll')}</button>
            <button type="button" role="radio" aria-checked={d.freeScope === 'xmas'} className={d.freeScope === 'xmas' ? 'on' : ''} onClick={() => edit({ freeScope: 'xmas' })}>{s('feeScopeXmas')}</button>
          </div>
          <p className="d-hint">{s(d.freeScope === 'all' ? 'feeScopeAllHint' : 'feeScopeXmasHint', { n: iqd(d.freeFrom) })}</p>
        </>
      )}
      <div className="d-driver-actions">
        <button type="button" className="d-btn solid" disabled={!dirty} onClick={save}>{s('save')}</button>
        {dirty ? <small className="d-hint">{s('driversUnsaved')}</small> : done && <small className="d-hint" role="status">{s('driversSaved')}</small>}
      </div>
    </Card>
  )
}
