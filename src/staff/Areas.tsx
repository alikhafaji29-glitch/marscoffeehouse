import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useLang } from '../i18n'
import { iqd } from '../account'
import type { Order } from '../account'
import { isCancelled, reasonText } from '../orders'
import type { Shop } from './store'
import { useS } from './strings'
import { Bars, Card, I, Stat } from './ui'

/*
 * Analytics → Delivery areas (owner's team, 2026-12-28: "where are most of our cancellations, and which area should we
 * expand into"). Everything is counted from the delivery orders of the chosen period and their map pins:
 * a street map with the orders in squares of about 550 m, how far orders are from the shop and how many of each
 * distance were cancelled, why orders were cancelled, and the one point that would have the most orders close by.
 * Distances are straight lines. Orders without a pin are in the totals and the reasons, not on the map.
 */
type Pt = { lat: number; lng: number }
const R = 111.2 // km per degree of latitude
const dist = (a: Pt, b: Pt) => R * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180))
const CELL_LAT = 0.005, CELL_LNG = 0.006 // about 550 m each way at Iraq's latitude
const BANDS: [number, number][] = [[0, 2], [2, 4], [4, 6], [6, 8], [8, 12], [12, Infinity]]
const RADII = [4, 6, 8] as const
// one hue each, light to dark: orders in navy, cancellations in caramel, orders refused for area in plum
type Mode = 'orders' | 'cancelled' | 'refused'
const MODES: Mode[] = ['orders', 'refused'] // the Cancelled view was on the switch for a day; the owner kept these two (2026-12-28)
const pick = (c: Cell, mode: Mode) => (mode === 'orders' ? c.n : mode === 'cancelled' ? c.cancelled : c.refused)
const RAMP = { refused: ['#e3cfe6', '#c9a3cf', '#ac77b5', '#8a4e94', '#63306c'], orders: ['#c9d3ee', '#9aabdc', '#6b82c6', '#3f589f', '#203469'], cancelled: ['#f6dcc0', '#efbf8d', '#e6a05c', '#dc8638', '#a85f1f'] }
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0)
const last9 = (o: Order) => (o.delivery?.phone || o.customer?.phone || '').replace(/\D/g, '').slice(-9)
/** a cancelled order that never was one: staff's own tests, and an order merged into another */
const notReal = (o: Order) => isCancelled(o) && (/^test/i.test(o.cancelReason ?? '') || !!o.cancelReason?.startsWith('merged:'))

interface Cell { key: string; lat: number; lng: number; n: number; cancelled: number; refused: number; people: number; total: number }

export default function Areas({ orders, shops, rangeName }: { orders: Order[]; shops: Shop[]; rangeName: string }) {
  const s = useS()
  const { t } = useLang()
  const [mode, setMode] = useState<Mode>('orders')
  const [radius, setRadius] = useState<(typeof RADII)[number]>(6)

  const a = useMemo(() => {
    const del = orders.filter((o) => o.fulfil === 'delivery' && !o.replenish && !notReal(o))
    const withPin = del.filter((o) => o.delivery?.location).map((o) => ({ o, pt: { lat: o.delivery!.location!.lat, lng: o.delivery!.location!.lng } }))
    // where distances start: the shop (the nearest, where a branch has two); no shop saved = the middle of the orders
    const mid: Pt | null = withPin.length ? { lat: withPin.reduce((x, p) => x + p.pt.lat, 0) / withPin.length, lng: withPin.reduce((x, p) => x + p.pt.lng, 0) / withPin.length } : null
    const from: Pt[] = shops.length ? shops : mid ? [mid] : []
    // a pin in another city (a customer who chose the wrong branch) would stretch the map and every average
    const pinned = withPin.map((p) => ({ ...p, km: from.length ? Math.min(...from.map((f) => dist(f, p.pt))) : 0 })).filter((p) => p.km <= 40)
    const kms = pinned.map((p) => p.km).sort((x, y) => x - y)
    const at = (q: number) => (kms.length ? kms[Math.min(kms.length - 1, Math.floor(q * kms.length))] : 0)
    const bands = BANDS.map(([lo, hi]) => {
      const inBand = pinned.filter((p) => p.km >= lo && p.km < hi)
      return { lo, hi, n: inBand.length, cancelled: inBand.filter((p) => isCancelled(p.o)).length }
    })
    const cells = new Map<string, Cell & { phones: Set<string> }>()
    for (const p of pinned) {
      const i = Math.floor(p.pt.lat / CELL_LAT), j = Math.floor(p.pt.lng / CELL_LNG)
      const key = `${i}|${j}`
      let c = cells.get(key)
      if (!c) { c = { key, lat: i * CELL_LAT, lng: j * CELL_LNG, n: 0, cancelled: 0, refused: 0, people: 0, total: 0, phones: new Set() }; cells.set(key, c) }
      c.n++
      if (isCancelled(p.o)) c.cancelled++; else c.total += p.o.total
      if (p.o.cancelReason === 'r:area') c.refused++
      const ph = last9(p.o); if (ph) c.phones.add(ph)
    }
    const list: Cell[] = [...cells.values()].map(({ phones, ...c }) => ({ ...c, people: phones.size }))
    const cancelled = del.filter(isCancelled)
    const reasons = new Map<string, number>()
    for (const o of cancelled) {
      const r = o.cancelReason?.startsWith('r:') ? reasonText(o.cancelReason, t) : (o.cancelReason ?? '').trim() || '-'
      reasons.set(r, (reasons.get(r) ?? 0) + 1)
    }
    const named = new Map<string, number>()
    // the area a customer picked at checkout, where the branch has a list of them (read loosely: not every version of the site has it)
    for (const o of del) { const area = (o.delivery as { area?: string } | undefined)?.area; if (area) named.set(area, (named.get(area) ?? 0) + 1) }
    return {
      del: del.length, pinned, from, bands, cells: list, cancelled: cancelled.length,
      refused: cancelled.filter((o) => o.cancelReason === 'r:area').length,
      refusedPinned: pinned.filter((p) => p.o.cancelReason === 'r:area').length,
      median: at(0.5), p80: at(0.8),
      reasons: [...reasons].sort((x, y) => y[1] - x[1]).slice(0, 8),
      named: [...named].sort((x, y) => y[1] - x[1]).slice(0, 10),
    }
  }, [orders, shops, t])

  // the one point with the most orders within the chosen distance, tried at the middle of every square that has orders
  const best = useMemo(() => {
    const pts = a.pinned.map((p) => p.pt)
    if (pts.length < 20) return null
    const near = (c: Pt) => pts.reduce((n, p) => n + (dist(c, p) <= radius ? 1 : 0), 0)
    let top: { pt: Pt; n: number } | null = null
    for (const c of a.cells) {
      const pt = { lat: c.lat + CELL_LAT / 2, lng: c.lng + CELL_LNG / 2 }
      const n = near(pt)
      if (!top || n > top.n) top = { pt, n }
    }
    const shopNow = a.from.length ? pts.reduce((n, p) => n + (Math.min(...a.from.map((f) => dist(f, p))) <= radius ? 1 : 0), 0) : 0
    return top && { ...top, shopNow, of: pts.length, away: a.from.length ? Math.min(...a.from.map((f) => dist(f, top!.pt))) : 0 }
  }, [a, radius])

  const busiest = useMemo(() => [...a.cells].sort((x, y) => pick(y, mode) - pick(x, mode) || y.n - x.n).filter((c) => pick(c, mode) > 0).slice(0, 8), [a.cells, mode])
  const maxBand = Math.max(1, ...a.bands.map((b) => b.n))
  const km = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} km`
  const maps = (p: Pt) => `https://www.google.com/maps?q=${p.lat.toFixed(5)},${p.lng.toFixed(5)}`

  if (!a.del) return <p className="d-empty">{s('noOrdersRange')}</p>
  return (
    <>
      <div className="d-stats">
        <Stat icon={<I.bike />} tone="sky" value={a.del.toLocaleString('en-US')} label={s('arDelivery')} note={s('arWithPin', { n: a.pinned.length, p: pct(a.pinned.length, a.del) })} />
        <Stat icon={<I.clock />} value={a.pinned.length ? km(a.median) : '-'} label={s('arMedian')} note={a.pinned.length ? s('arP80', { km: km(a.p80) }) : undefined} />
        <Stat icon={<I.receipt />} tone="caramel" value={`${pct(a.cancelled, a.del)}%`} label={s('arCancelRate')} note={s('arCancelN', { n: a.cancelled })} />
        <Stat icon={<I.receipt />} tone="red" value={a.refused.toLocaleString('en-US')} label={s('arRefused')} note={s('arRefusedNote')} />
      </div>

      <Card title={s('arMapTitle')} sub={`${rangeName} · ${s('arMapSub')}`}
        right={<div className="d-seg small" role="tablist" aria-label={s('arShow')}>
          {MODES.map((m) => <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{s(m === 'orders' ? 'orders' : m === 'cancelled' ? 'arCancelled' : 'arRefused')}</button>)}
        </div>}>
        {a.pinned.length
          ? <AreaMap cells={a.cells} shops={shops} best={best?.pt ?? null} radius={radius} mode={mode} words={{ orders: s('orders'), cancelled: s('arCancelled'), refused: s('arRefused'), people: s('arPeople'), best: s('arBestPin', { km: radius }), fewer: s('arFewer'), more: s('arMore') }} />
          : <p className="d-empty">{s('arNoPins')}</p>}
        {mode === 'refused' && a.pinned.length > 0 && <p className="d-hint">{s('arRefusedOnMap', { n: a.refusedPinned, of: a.refused })}</p>}
      </Card>

      <div className="d-grid2">
        <Card title={s('arBandsTitle')} sub={s(shops.length ? 'arBandsSub' : 'arBandsSubNoShop')}>
          <table className="d-steps">
            <thead><tr><th>{s('arBand')}</th><th>{s('orders')}</th><th aria-hidden="true" /><th>{s('arCancelled')}</th><th>{s('arRate')}</th></tr></thead>
            <tbody>
              {a.bands.map((b) => (
                <tr key={b.lo}>
                  <th scope="row" dir="ltr">{b.hi === Infinity ? `${b.lo}+ km` : `${b.lo}–${b.hi} km`}</th>
                  <td><b>{b.n}</b></td>
                  <td className="d-steps-bar">{b.n > 0 && <i style={{ width: `${Math.max(2, (b.n / maxBand) * 100)}%` }} />}</td>
                  <td>{b.cancelled}</td>
                  <td>{b.n ? `${((b.cancelled / b.n) * 100).toFixed(1)}%` : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="d-hint">{s('arStraight')}</p>
        </Card>
        <Card title={s('arWhyTitle')} sub={s('arWhySub', { n: a.cancelled })}>
          <Bars tone="caramel" rows={a.reasons.map(([label, value]) => ({ label, value, share: pct(value, a.cancelled) }))} empty={s('arNoCancels')} />
        </Card>
      </div>

      <Card title={s('arBestTitle')} sub={s('arBestSub')}
        right={<div className="d-seg small" role="tablist" aria-label={s('arWithin')}>
          {RADII.map((r) => <button key={r} type="button" role="tab" aria-selected={radius === r} className={radius === r ? 'on' : ''} onClick={() => setRadius(r)}><span dir="ltr">{r} km</span></button>)}
        </div>}>
        {best ? (
          <>
            <table className="d-steps">
              <thead><tr><th>{s('arFromWhere')}</th><th>{s('arWithinN', { km: radius })}</th><th aria-hidden="true" /><th>{s('arShare')}</th></tr></thead>
              <tbody>
                {a.from.length > 0 && shops.length > 0 && (
                  <tr><th scope="row">{s('arShopNow')}</th><td><b>{best.shopNow}</b></td><td className="d-steps-bar"><i style={{ width: `${Math.max(2, pct(best.shopNow, best.of))}%` }} /></td><td>{pct(best.shopNow, best.of)}%</td></tr>
                )}
                <tr className="total"><th scope="row">{s('arBestPoint')}</th><td><b>{best.n}</b></td><td className="d-steps-bar"><i style={{ width: `${Math.max(2, pct(best.n, best.of))}%` }} /></td><td>{pct(best.n, best.of)}%</td></tr>
              </tbody>
            </table>
            <p className="d-hint">
              {shops.length > 0 && `${s('arBestAway', { km: km(best.away) })} `}
              <a href={maps(best.pt)} target="_blank" rel="noreferrer">{s('openInMaps')}</a>
              {' · '}{s('arBestNote')}
            </p>
          </>
        ) : <p className="d-empty">{s('arTooFew')}</p>}
      </Card>

      <div className="d-grid2">
        <Card title={s(mode === 'orders' ? 'arSpotsTitle' : mode === 'cancelled' ? 'arSpotsCancelTitle' : 'arSpotsRefusedTitle')} sub={s('arSpotsSub')}>
          {busiest.length ? (
            <table className="d-steps">
              <thead><tr><th>#</th><th>{s('orders')}</th><th>{s('arCancelled')}</th>{mode === 'refused' && <th>{s('arRefused')}</th>}<th>{s('arPeople')}</th><th>{s('arAvg')}</th><th aria-hidden="true" /></tr></thead>
              <tbody>
                {busiest.map((c, i) => (
                  <tr key={c.key}>
                    <th scope="row">{i + 1}</th>
                    <td><b>{c.n}</b></td>
                    <td>{c.cancelled}</td>
                    {mode === 'refused' && <td><b>{c.refused}</b></td>}
                    <td>{c.people}</td>
                    <td>{c.n - c.cancelled ? iqd(Math.round(c.total / (c.n - c.cancelled))) : '-'}</td>
                    <td><a href={maps({ lat: c.lat + CELL_LAT / 2, lng: c.lng + CELL_LNG / 2 })} target="_blank" rel="noreferrer">{s('openInMaps')}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="d-empty">{s('arNoPins')}</p>}
        </Card>
        {a.named.length > 0 && (
          <Card title={s('arNamedTitle')} sub={s('arNamedSub')}>
            <Bars rows={a.named.map(([label, value]) => ({ label, value, share: pct(value, a.del) }))} empty={s('noOrdersRange')} />
          </Card>
        )}
      </div>
    </>
  )
}

/* the street map: OpenStreetMap under squares coloured by how many orders (or cancellations) they hold, the shop(s),
 * and the suggested point with its circle. Only the map pictures are asked of OpenStreetMap: no order leaves the page. */
function AreaMap({ cells, shops, best, radius, mode, words }: { cells: Cell[]; shops: Shop[]; best: Pt | null; radius: number; mode: Mode; words: { orders: string; cancelled: string; refused: string; people: string; best: string; fewer: string; more: string } }) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const fitted = useRef('')
  const value = (c: Cell) => pick(c, mode)
  // five steps with about the same number of squares in each, so one very busy square does not flatten the rest
  const steps = useMemo(() => {
    const v = cells.map(value).filter((n) => n > 0).sort((x, y) => x - y)
    if (!v.length) return [] as number[]
    const cut = [0.2, 0.4, 0.6, 0.8].map((q) => v[Math.min(v.length - 1, Math.floor(q * v.length))])
    return [...new Set([v[0], ...cut.map((n) => n + 1)])].filter((n) => n <= v[v.length - 1]).slice(0, 5)
  }, [cells, mode]) // eslint-disable-line react-hooks/exhaustive-deps
  const ramp = RAMP[mode].slice(RAMP[mode].length - Math.max(1, steps.length))
  const stepOf = (n: number) => { let i = 0; steps.forEach((from, k) => { if (n >= from) i = k }); return i }

  useEffect(() => {
    if (!box.current || map.current) return
    const m = L.map(box.current, { scrollWheelZoom: false, attributionControl: true })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap' }).addTo(m)
    layer.current = L.layerGroup().addTo(m)
    map.current = m
    return () => { m.remove(); map.current = null; layer.current = null }
  }, [])

  useEffect(() => {
    const m = map.current, g = layer.current
    if (!m || !g) return
    g.clearLayers()
    for (const c of cells) {
      const n = value(c)
      if (!n) continue
      L.rectangle([[c.lat, c.lng], [c.lat + CELL_LAT, c.lng + CELL_LNG]], { stroke: false, fillColor: ramp[stepOf(n)], fillOpacity: 0.78 })
        .bindTooltip(`${c.n} ${words.orders} · ${c.cancelled} ${words.cancelled}${mode === 'refused' ? ` · ${c.refused} ${words.refused}` : ''} · ${c.people} ${words.people}`, { sticky: true })
        .addTo(g)
    }
    for (const sh of shops) {
      L.circle([sh.lat, sh.lng], { radius: radius * 1000, color: '#203469', weight: 1.5, dashArray: '6 6', fill: false, interactive: false }).addTo(g)
      L.circleMarker([sh.lat, sh.lng], { radius: 8, color: '#fff', weight: 2.5, fillColor: '#12182b', fillOpacity: 1 }).bindTooltip(sh.name, { permanent: true, direction: 'top', offset: [0, -8] }).addTo(g)
    }
    if (best) {
      L.circle([best.lat, best.lng], { radius: radius * 1000, color: '#a85f1f', weight: 2, dashArray: '2 6', fill: false, interactive: false }).addTo(g)
      L.circleMarker([best.lat, best.lng], { radius: 8, color: '#a85f1f', weight: 3, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(words.best, { permanent: true, direction: 'bottom', offset: [0, 8] }).addTo(g)
    }
    // the view follows the orders once per set of squares, not on every switch: staff keep where they zoomed
    const sig = `${cells.length}|${cells[0]?.key ?? ''}|${shops.length}`
    if (fitted.current !== sig && cells.length) {
      fitted.current = sig
      const lats = cells.map((c) => c.lat).sort((x, y) => x - y), lngs = cells.map((c) => c.lng).sort((x, y) => x - y)
      const q = (v: number[], p: number) => v[Math.min(v.length - 1, Math.floor(p * v.length))]
      // the middle 96 % of the squares: a few far pins do not shrink the city to a dot
      const b = L.latLngBounds([q(lats, 0.02), q(lngs, 0.02)], [q(lats, 0.98) + CELL_LAT, q(lngs, 0.98) + CELL_LNG])
      for (const sh of shops) b.extend([sh.lat, sh.lng])
      m.fitBounds(b, { padding: [16, 16] })
    }
  }, [cells, shops, best, radius, mode, steps.join()]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div ref={box} className="d-map" dir="ltr" />
      {steps.length > 0 && (
        <div className="d-map-legend" dir="ltr" aria-label={words[mode]}>
          <span>{words.fewer}</span>
          {steps.map((from, i) => <span key={from} className="step"><i style={{ background: ramp[i] }} />{i === steps.length - 1 ? `${from}+` : steps[i + 1] - 1 > from ? `${from}–${steps[i + 1] - 1}` : from}</span>)}
          <span>{words.more}</span>
        </div>
      )}
    </>
  )
}
