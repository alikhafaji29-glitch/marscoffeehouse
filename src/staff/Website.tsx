import { useEffect, useRef, useState } from 'react'
import { COTD_DEFAULT, HOME_SECS, SITE_TEXTS, SLIDE_IDS, branchName, feesFor, homeFor, offersFor, settingsFor, update, useStaff, xmasFor } from './store'
import type { FeeSet, HomeSec, L3, Offer, Settings, SiteText, SlideId, SlideMedia } from './store'
import { mediaUrl, removeSlideFiles, siteUrl, uploadSlide } from '../menuAdmin'
import { siteTextDefault } from '../siteText'
import type { SKey } from './strings'
import { useS } from './strings'
import { ALL_ITEMS, MENU } from '../menu'
import { CURATED } from '../menu'
import { catLabel } from '../components/MenuSection'
import { useLang } from '../i18n'
import { isSock } from '../shop'
import { dealPrice } from '../lastAdd'
import { FESTIVE_UNTIL } from '../christmas'
import { iqd } from '../account'
import { backendOn } from '../backend'
import { Card, Field, I, Switch } from './ui'
import { ItemPicker, L3Fields } from './Events'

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

      <SlideMediaCard key={'m' + b} />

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
      <LastAdd key={'l' + b} />
      <Texts key={'t' + b} />
      <p className="demo-note">{s(backendOn ? 'siteSaved' : 'savedAuto')}</p>
    </div>
  )
}

/* Add to your order: the row at the bottom of the customer's order sheet. The switch and the list save at once; a price is
 * saved when its box is left, and counts only while it is under the menu price. */
function LastAdd() {
  const s = useS()
  const data = useStaff()
  const set = settingsFor(data.branch).lastAdd ?? {}
  const items = set.items ?? []
  const save = (p: Partial<NonNullable<Settings['lastAdd']>>) => update((st) => ({ settings: { ...st.settings, [st.branch]: { ...settingsFor(st.branch), lastAdd: { ...settingsFor(st.branch).lastAdd, ...p } } } }))
  const setItem = (name: string, p: { deal?: boolean; price?: number }) => save({ items: items.map((x) => (x.name === name ? { ...x, ...p } : x)) })
  const { lang } = useLang()
  // a whole category at once (owner, 2026-12-21): its items the branch sells and the row does not have yet, at the end
  const cats = MENU.filter((c) => !CURATED.includes(c.id)).map((c) => ({ id: c.id, names: c.items.filter((i) => !i.hidden || i.offMenu).map((i) => i.name) })).filter((c) => c.names.length)
  const addCat = (id: string) => { const have = new Set(items.map((x) => x.name)); const fresh = (cats.find((c) => c.id === id)?.names ?? []).filter((n, i, l) => !have.has(n) && l.indexOf(n) === i); if (fresh.length) save({ items: [...items, ...fresh.map((name) => ({ name }))] }) }
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= items.length) return; const l = [...items]; [l[i], l[j]] = [l[j], l[i]]; save({ items: l }) }
  const menuPrice = (name: string) => { const it = ALL_ITEMS.find((i) => i.name === name); return it ? (Array.isArray(it.price) ? it.price[0] : it.price) : 0 }
  return (
    <Card title={s('lastAddTitle')} sub={s('lastAddSub')}>
      <div className="d-switch-row">
        <span className="d-row-icon"><I.money /></span>
        <div><b>{s('lastAddShow')}</b><small>{s('lastAddShowHint')}</small></div>
        <Switch on={!!set.on} onChange={(v) => save({ on: v })} label={s('lastAddShow')} />
      </div>
      {set.on && (['positive', 'events'] as const).map((k) => (
        <div key={k} className="d-switch-row line">
          <div><b>{s(k === 'positive' ? 'lastAddPositive' : 'lastAddEvents')}</b><small>{s(k === 'positive' ? 'lastAddPositiveHint' : 'lastAddEventsHint')}</small></div>
          <Switch on={!!set[k]} onChange={(v) => save({ [k]: v })} label={s(k === 'positive' ? 'lastAddPositive' : 'lastAddEvents')} />
        </div>
      ))}
      <ItemPicker label={s('lastAddItems')} value={items.map((x) => x.name)} onChange={(v) => save({ items: v.map((n) => items.find((x) => x.name === n) ?? { name: n }) })} />
      <Field label={s('lastAddCat')} hint={s('lastAddCatHint')}>
        <select value="" onChange={(e) => addCat(e.target.value)}>
          <option value="">{s('lastAddCatPick')}</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{catLabel(c.id, lang)} · {c.names.length}</option>)}
        </select>
      </Field>
      {items.map((x, i) => {
        const was = menuPrice(x.name)
        const bad = !!x.deal && dealPrice(was, true, x.price) === was
        return (
          <div key={x.name} className="d-switch-row line d-lastadd">
            <span className="d-site-n">{i + 1}</span>
            <div><b>{x.name}</b><small>{s('lastAddMenuPrice')}: <span dir="ltr">{iqd(was)} IQD</span>{bad && <em> · {s('lastAddBad')}</em>}</small></div>
            {x.deal && <Field label={s('lastAddPrice')}><input key={x.price ?? 0} type="number" inputMode="numeric" min={0} step={250} dir="ltr" aria-label={`${s('lastAddPrice')}: ${x.name}`} defaultValue={x.price || ''} onBlur={(e) => setItem(x.name, { price: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></Field>}
            <Switch on={!!x.deal} onChange={(v) => setItem(x.name, { deal: v })} label={`${s('lastAddDeal')}: ${x.name}`} />
            <span className="d-site-move">
              <button type="button" className="d-icon-btn" disabled={i === 0} aria-label={`${s('moveUp')}: ${x.name}`} title={s('moveUp')} onClick={() => move(i, -1)}><I.chevron dir="up" /></button>
              <button type="button" className="d-icon-btn" disabled={i === items.length - 1} aria-label={`${s('moveDown')}: ${x.name}`} title={s('moveDown')} onClick={() => move(i, 1)}><I.chevron dir="down" /></button>
            </span>
          </div>
        )
      })}
      <p className="d-hint">{s('lastAddHint')}</p>
    </Card>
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

/* The top slides' own videos and photos: a tall cut for phones and a wide one for computers, each a video (MP4 / WebM up
 * to 12 MB, stored as it is) or a photo. Stored as soon as it is uploaded; "the site's own" goes back to what came with
 * the site. One cut alone is used on both. */
const SLIDE_NAME: Record<SlideId, SKey> = { positive: 'slidePositive', xmas: 'slideXmas', night: 'slideNight' }
function SlideMediaCard() {
  const s = useS()
  const data = useStaff()
  const slides = settingsFor(data.branch).slides ?? {}
  const fileRef = useRef<HTMLInputElement>(null)
  const [target, setTarget] = useState<[SlideId, 'phone' | 'wide'] | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const store = (id: SlideId, slot: 'phone' | 'wide', m?: SlideMedia) => update((st) => {
    const set = settingsFor(st.branch)
    const one = { ...set.slides?.[id] }
    if (m) one[slot] = m; else delete one[slot]
    return { settings: { ...st.settings, [st.branch]: { ...set, slides: { ...set.slides, [id]: one } } } }
  })
  const pick = async (file: File | undefined) => {
    if (!file || !target) return
    const [id, slot] = target
    setBusy(id + slot); setErr('')
    const res = await uploadSlide(id, slot, file)
    setBusy('')
    if (!res.ok) { setErr(s(res.why === 'big' ? 'mediaBig' : res.why === 'bad' ? 'mediaBad' : 'mediaFailed')); return }
    const old = slides[id]?.[slot]
    store(id, slot, res.media)
    removeSlideFiles(old)
  }
  const reset = (id: SlideId, slot: 'phone' | 'wide') => { const old = slides[id]?.[slot]; store(id, slot); removeSlideFiles(old) }
  return (
    <Card title={s('mediaTitle')} sub={s('mediaSub')}>
      <input ref={fileRef} type="file" accept="video/mp4,video/webm,image/*" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
      {SLIDE_IDS.map((id) => (
        <div key={id} className="d-site-media">
          <p className="d-form-title">{s(SLIDE_NAME[id])}</p>
          <ul>
            {(['phone', 'wide'] as const).map((slot) => {
              const m = slides[id]?.[slot]
              const pic = m ? (m.kind === 'image' ? mediaUrl(m.src) : m.poster ? mediaUrl(m.poster) : '') : ''
              return (
                <li key={slot}>
                  <span className={'d-site-thumb ' + slot}>
                    {pic ? <img src={pic} alt="" /> : m ? <video src={siteUrl(m.src)} muted playsInline preload="metadata" /> : <I.eye />}
                  </span>
                  <span><b>{s(slot === 'phone' ? 'mediaPhone' : 'mediaWide')}</b><small>{m ? s(m.kind === 'video' ? 'mediaOwnVideo' : 'mediaOwnPhoto') : s('mediaDefault')}</small></span>
                  <button type="button" className="d-btn outline small" disabled={!!busy} onClick={() => { setTarget([id, slot]); fileRef.current?.click() }}>{busy === id + slot ? s('photoBusy') : m ? s('mediaChange') : s('mediaUpload')}</button>
                  {m && <button type="button" className="d-btn text small" disabled={!!busy} onClick={() => reset(id, slot)}>{s('mediaReset')}</button>}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {err && <p className="d-error" role="alert">{err}</p>}
      <p className="d-hint">{s('mediaHint')}</p>
    </Card>
  )
}

/* The site's sentences staff may reword, in the three languages. A draft: stored on Save. The boxes start with the site's
 * own words; a text left as the site wrote it is not stored, so it keeps following the site. */
const TEXT_NAME: Record<SiteText, [SKey, SKey]> = { greatDay: ['textBand', 'textBandHint'], xmasFreeDelivery: ['textXmas', 'textXmasHint'], xmasShift: ['textToppings', 'textToppingsHint'], giftSocks: ['textGift', 'textGiftHint'], lastAddTitle: ['textPicked', 'textPickedHint'] }
const textDefault = (k: SiteText): L3 => ({ en: siteTextDefault(k, 'en'), ar: siteTextDefault(k, 'ar'), ku: siteTextDefault(k, 'ku') })
function Texts() {
  const s = useS()
  const data = useStaff()
  const own = settingsFor(data.branch).texts ?? {}
  const start = (): Record<SiteText, L3> => Object.fromEntries(SITE_TEXTS.map((k) => [k, { ...textDefault(k), ...own[k] }])) as Record<SiteText, L3>
  const key = JSON.stringify(own)
  const [d, setD] = useState(start)
  const [done, setDone] = useState(false)
  useEffect(() => { setD(start()) }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(d) !== JSON.stringify(start())
  const isDefault = (k: SiteText) => JSON.stringify(d[k]) === JSON.stringify(textDefault(k))
  const save = () => {
    // an empty box means the site's own words in that language
    const texts = Object.fromEntries(SITE_TEXTS.filter((k) => !isDefault(k)).map((k) => [k, { en: d[k].en.trim() || textDefault(k).en, ar: d[k].ar.trim() || textDefault(k).ar, ku: d[k].ku.trim() || textDefault(k).ku }]))
    update((st) => ({ settings: { ...st.settings, [st.branch]: { ...settingsFor(st.branch), texts } } }))
    setDone(true)
  }
  return (
    <Card title={s('textsTitle')} sub={s('textsSub')}>
      {SITE_TEXTS.map((k) => (
        <div key={k} className="d-site-text">
          <p className="d-form-title">{s(TEXT_NAME[k][0])}</p>
          <p className="d-hint">{s(TEXT_NAME[k][1])}</p>
          <L3Fields area rows={2} label={s('textWords')} value={d[k]} onChange={(v) => { setDone(false); setD({ ...d, [k]: v }) }} />
          {!isDefault(k) && <div><button type="button" className="d-btn text small" onClick={() => { setDone(false); setD({ ...d, [k]: textDefault(k) }) }}>{s('textReset')}</button></div>}
        </div>
      ))}
      <div className="d-driver-actions">
        <button type="button" className="d-btn solid" disabled={!dirty} onClick={save}>{s('save')}</button>
        {dirty ? <small className="d-hint">{s('driversUnsaved')}</small> : done && <small className="d-hint" role="status">{s('driversSaved')}</small>}
      </div>
    </Card>
  )
}
