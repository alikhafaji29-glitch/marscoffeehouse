import { useEffect, useState } from 'react'
import { pixelCheckout } from '../pixel'
import { PickupSwitch } from './PickupSwitch'
import { useLang } from '../i18n'
import { unlockAudio } from '../chime'
import { useCart } from '../cart'
import { iqd, localPhone, payAtPickup, payFromWallet, placeOfferOrder, saveContact, savedContact, sendDrinkGift, useAccount, useMyOrders, validPhone } from '../account'
import { SendToFriend } from './SendToFriend'
import type { Delivery, GeoPoint } from '../account'
import { ShareLocation, mapsLink } from './ShareLocation'
import { OrderTracker } from './OrderTracker'
import { TimeWheel } from './TimeWheel'
import { MissingBox, goToMissing } from './MissingBox'
import { AreaPick } from './AreaPick'
import { AREA_OTHER, areaFee, areasFor } from '../deliveryAreas'
import type { Missing } from './MissingBox'
import { settingsFor } from '../staff/store'
import { PausedBox } from './PausedBox'
import { arrivalSlots, timeText } from '../orders'
import { clockNow } from '../clock'
import { useS } from '../staff/strings'
import { FEATURES } from '../features'
import { siteText } from '../siteText'
import { withFrom } from '../serviceFee'
import { festive, xmasTotal } from '../christmas'
import { feesFor } from '../staff/store'
import { useStaff } from '../staff/store'

/*
 * How to pay: at pickup (demo order, nothing charged) or from the demo wallet;
 * both record the order and start the tracker. This is the website, there is
 * no app and no other ordering site (owner, 2026-09-12), so nothing else is offered.
 */
export function OrderModal({ onClose }: { onClose: () => void }) {
  const { t, lang } = useLang()
  const s = useS()
  const set = settingsFor() // the branch's order settings (staff dashboard → Tools)
  const { lines, total, clear, basket } = useCart()
  useEffect(() => { if (lines.length && total > 0) pixelCheckout(lines, total) }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once, when the order screen opens
  // Kirkuk's Christmas Collection: 6,000 IQD or more of it on a delivery order is delivered free (christmas.ts)
  const { customerBranch } = useStaff()
  const xmas = festive() ? xmasTotal(lines) : 0 // a branch without the collection has none of it in the basket
  const a = useAccount()
  const [note, setNote] = useState('')
  const [staffNote, setStaffNote] = useState('') // the customer's note for the café
  const [paid, setPaid] = useState<{ orderId: string; uid?: string; points: number; reward: boolean } | null>(null)
  // Delivery first when the branch delivers (owner, 2026-10-24: customers thought ordering defaulted to pickup)
  const [how, setHow] = useState<'pickup' | 'delivery'>(set.delivery ? 'delivery' : 'pickup')
  const [phone, setPhone] = useState(() => a?.phone ?? savedContact().phone ?? '')
  const [address, setAddress] = useState(() => a?.address ?? savedContact().address ?? '')
  // no sign-in needed to order (owner, 2026-10-22): a customer who is not signed in gives a name and a number, as in
  // the Positive Hours order; the device remembers them for next time and follows the order live
  const [name, setName] = useState(() => a?.name ?? savedContact().name ?? '')
  const guestMode = !a && total > 0
  const mine = useMyOrders()
  const [location, setLocation] = useState<GeoPoint | null>(null)
  const [area, setArea] = useState('') // Kirkuk delivery: the area picked from the list ('' not yet, AREA_OTHER not in the list)
  const [arriveAt, setArriveAt] = useState(0) // a pickup: when the customer will arrive (ms; owner, 2026-10-22)
  // Coffee of the day is for pickup only (owner, 2026-10-22): an order holding one is picked up, at a time on the wheel
  const pickupOnly = lines.some((l) => l.opts?.includes('Coffee of the day'))
  const [missing, setMissing] = useState<Missing[]>([]) // what kept the order from being placed (owner, 2026-10-22)
  const [missOpen, setMissOpen] = useState(false)
  const filled = (m: Missing) => setMissing((x) => x.filter((y) => y !== m))
  /** everything missing at once; a shared pin stands in for the address */
  const check = (): boolean => {
    const miss: Missing[] = []
    if (how !== 'delivery' && arriveAt < clockNow().getTime()) miss.push('arrive')
    if (guestMode && name.trim().length < 2) miss.push('name')
    if ((guestMode || how === 'delivery') && !validPhone(phone)) miss.push('phone')
    // delivery needs the shared pin or a typed address, either one, as in Positive Hours (owner, 2026-10-29: "orders from
    // menu requires location, not like positive hours"; the pin alone was required since 2026-10-23)
    if (how === 'delivery' && !location && address.trim().length < 5) miss.push('where')
    if (how === 'delivery' && areasFor(customerBranch).length && !area) miss.push('area')
    if (miss.length) { setMissing(miss); setMissOpen(true); return false }
    return true
  }
  useEffect(() => { if (pickupOnly && how !== 'pickup') setHow('pickup') }, [pickupOnly, how])
  const canWallet = !!a && total > 0
  const placed = paid ? mine.find((o) => (paid.uid ? o.uid === paid.uid : o.id === paid.orderId)) : undefined // by its identity: the number can change
  // Erbil (owner, 2026-12-11: "500 service fee always, if the order is under 6000 add delivery fee, if exceeds 6000 only
  // service fee without delivery fee"): every order pays the service fee; a delivery of 6,000 IQD or more (the items,
  // before the fee) is delivered free, under that the usual delivery fee is added. Kirkuk keeps the Christmas rule.
  // The numbers are the branch's own since 2026-12-12 (Dashboard → Website; feesFor): the service fee, whether delivery
  // is free from an amount, and what counts toward it: the whole order ('all', Erbil) or the Christmas Collection ('xmas').
  const fees = feesFor(customerBranch)
  const whole = fees.freeScope === 'all'
  const freeRule = fees.freeOn && fees.freeFrom > 0 && (whole || festive())
  const counted = whole ? total : xmas
  const freeDel = how === 'delivery' && freeRule && counted >= fees.freeFrom
  const feeDue = how === 'delivery' && freeRule && (whole || xmas > 0) && !freeDel // under the amount: the order goes through, the usual delivery fee is added
  // the service fee, on every order, delivery or pickup (the database checks it: orders_service_fee)
  const svc = Math.max(0, fees.service || 0)
  const grand = total + svc
  const delivFlag = { ...(freeDel ? { freeDelivery: true } : feeDue ? { deliveryFeeDue: true } : {}), ...(svc && { serviceFee: svc }) }
  // orders by WhatsApp: the order written out, for the customer to send to the branch
  const waLink = placed && set.reach === 'whatsapp'
    ? `https://wa.me/${set.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent([`Mars CoffeeHouse · #${placed.id}`, ...placed.items, ...(placed.serviceFee ? [s('inclFee', { n: iqd(placed.serviceFee) })] : []), `${iqd(placed.total)} IQD`, ...(placed.freeDelivery ? [(feesFor(placed.branch).freeScope === 'all' ? withFrom(t('freeDelLine'), feesFor(placed.branch).freeFrom) : t('xmasFreeLine'))] : placed.deliveryFeeDue ? [t('xmasFeeLine')] : []), ...(placed.delivery ? [`${t('getDelivery')}: ${placed.delivery.address} · ${placed.delivery.phone}`, placed.delivery.location ? mapsLink(placed.delivery.location) : ''].filter(Boolean) : [t('getPickup'), ...(placed.arriveAt ? [s('arriveAt', { t: timeText(placed.arriveAt) })] : [])]), ...(placed.note ? [`${t('orderNote')}: ${placed.note}`] : [])].join('\n'))}`
    : ''

  const lineText = (l: (typeof lines)[number]) => `${l.name}${l.size ? ` (${l.size})` : ''}${l.opts?.length ? ` · ${l.opts.join(', ')}` : ''} ×${l.qty}`
  const itemLines = () => lines.map(lineText)
  // each line's amount, for the printed receipt
  const linePrices = () => Object.fromEntries(lines.map((l) => [lineText(l), l.price * l.qty]))
  /** the delivery details when delivering; null when something is missing (a note is shown) */
  const details = (): Delivery | undefined | null => {
    if (!check()) return null
    if (how !== 'delivery') return undefined
    const picked = area && area !== AREA_OTHER ? { area, fee: areaFee(customerBranch, area) } : {}
    return { phone: localPhone(phone), address: address.trim(), location: location ?? undefined, ...picked }
  }
  const payWallet = () => {
    unlockAudio() // this tap lets the order's status sounds play later
    const d = details(); if (d === null) return
    const res = payFromWallet(grand, itemLines(), d, staffNote.trim() || undefined, d ? undefined : arriveAt, { ...(d ? delivFlag : svc ? { serviceFee: svc } : {}), linePrices: linePrices() })
    if (!res.ok) { setNote(t('notEnough')); return }
    clear()
    setPaid(res)
  }
  const pickup = () => {
    unlockAudio()
    const d = details(); if (d === null) return
    if (guestMode) {
      saveContact({ name: name.trim(), phone: localPhone(phone), ...(d && { address: d.address }) })
      const res = placeOfferOrder({ total: grand, items: itemLines(), name: name.trim(), phone: localPhone(phone), address: d ? d.address : undefined, location: d?.location, area: d?.area, areaFee: d?.fee, note: staffNote.trim() || undefined, arriveAt: d ? undefined : arriveAt, freeDelivery: !!d && freeDel, deliveryFeeDue: !!d && feeDue, serviceFee: svc, linePrices: linePrices() })
      if (!res.ok) return
      clear()
      setPaid(res)
      return
    }
    const res = payAtPickup(grand, itemLines(), d, staffNote.trim() || undefined, d ? undefined : arriveAt, { ...(d ? delivFlag : svc ? { serviceFee: svc } : {}), linePrices: linePrices() })
    if (!res.ok) return
    clear()
    setPaid(res)
  }

  if (basket === 'gift') {
    // Surprise your friend: the whole gift basket goes to the friend's number + address, paid from the wallet
    const giftName = itemLines().join(', ')
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal gift-modal" onClick={(e) => e.stopPropagation()}>
          <h3>{t('sendGiftTitle')}</h3>
          <p className="modal-line small">{giftName}</p>
          {!a ? (
            <a className="btn-pill" href="#account" onClick={onClose}>{t('signInToSend')}</a>
          ) : (
            <>
              <p className="modal-line small">{t('giftDeliveredHint')} · {t('walletBalance')} {iqd(a.balance)} · <b dir="ltr">{iqd(total)} IQD</b></p>
              <SendToFriend
                payload={{ t: 'item', from: a.name, name: giftName, price: total, paid: total }}
                text={t('giftItemText').replace('{from}', a.name).replace('{item}', giftName)}
                charge={total}
                address
                send={(to, address) => sendDrinkGift(to, address, { name: giftName, price: total, items: itemLines() })}
                onSent={clear}
                onClose={onClose}
              />
            </>
          )}
        </div>
      </div>
    )
  }

  // the branch paused orders (Tools): the apology instead of the form; an order already placed still shows its receipt
  if (set.paused && !paid) return <PausedBox onClose={onClose} />

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        {paid ? (
          <>
            <h3>{(a?.name || name.trim()) ? t('thanksName').replace('{name}', (a?.name || name).trim().split(/\s+/)[0]) : t('orderPlaced')}</h3>
            {placed && <p className="modal-line">{t('thanksReady')}</p>}
            {placed && <OrderTracker order={placed} />}
            {waLink && <><a className="btn-pill" href={waLink} target="_blank" rel="noreferrer">{s('siteSendWhatsapp')}</a><p className="modal-line small">{s('siteWhatsappHint')}</p></>}
            {a && <p className="modal-line">{t('pointsEarned').replace('{n}', String(paid.points))}</p>}
            {paid.reward && <p className="modal-line"><b>{t('rewardUnlocked')}</b></p>}
            <button className="btn-pill" onClick={onClose}>{t('close')}</button>
          </>
        ) : (
          <>
            <h3>{t('howPay')}</h3>
            {(canWallet || guestMode) && (
              <>
                {guestMode && (
                  <div className="deliv-form guest-form">
                    <label data-field="name" className={missing.includes('name') ? 'missing' : ''}><span>{t('nameLabel')}</span><input value={name} maxLength={80} onChange={(e) => { setName(e.target.value); setNote(''); filled('name') }} autoComplete="given-name" /></label>
                    <label data-field="phone" className={missing.includes('phone') ? 'missing' : ''}><span>{t('deliveryPhone')}</span><input type="tel" inputMode="tel" dir="ltr" value={phone} onChange={(e) => { setPhone(e.target.value); setNote(''); filled('phone') }} autoComplete="tel" placeholder="0750 000 0000" /></label>
                  </div>
                )}
                {pickupOnly && <p className="modal-line small cotd-pickup-note">{s('cotdPickupOnly')}</p>}
                {!pickupOnly && set.pickup && set.delivery && <PickupSwitch on={how === 'pickup'} onChange={(p) => { setHow(p ? 'pickup' : 'delivery'); setNote('') }} />}
                {how === 'delivery' && (
                  <div className="deliv-form">
                    {!guestMode && <label data-field="phone" className={missing.includes('phone') ? 'missing' : ''}>
                      <span>{t('deliveryPhone')}</span>
                      <input type="tel" inputMode="tel" dir="ltr" value={phone} onChange={(e) => { setPhone(e.target.value); setNote(''); filled('phone') }} autoComplete="tel" />
                    </label>}
                    <div data-field="where" className={'place-fields' + (missing.includes('where') ? ' missing' : '')}>
                    <label>
                      <span>{t('deliveryAddress')}</span>
                      <textarea rows={2} maxLength={400} value={address} onChange={(e) => { setAddress(e.target.value); setNote(''); if (e.target.value.trim().length >= 5) filled('where') }} placeholder={t('addressHint')} autoComplete="street-address" />
                    </label>
                    <ShareLocation value={location} onChange={(p) => { setLocation(p); setNote(''); if (p) filled('where') }} />
                    </div>
                    <AreaPick branch={customerBranch} value={area} onChange={(v) => { setArea(v); setNote(''); if (v) filled('area') }} address={address} missing={missing.includes('area')} />
                  </div>
                )}
                {how === 'pickup' && (() => { const now = clockNow().getTime(); return (
                  <div className={'arrive' + (missing.includes('arrive') ? ' missing' : '')} data-field="arrive">
                    <span className="arrive-title">{s('arriveWhen')}</span>
                    <TimeWheel slots={arrivalSlots(now)} value={arriveAt} onChange={(at) => { setArriveAt(at); setNote(''); filled('arrive') }} label={s('arriveWhen')} />
                    {arriveAt > 0 && <small className="arrive-in">{s('arriveIn', { n: Math.max(1, Math.round((arriveAt - now) / 60_000)) })}</small>}
                  </div>
                ) })()}
                {how === 'delivery' && freeRule && whole && (
                  <p className={'modal-line small xmas-free' + (freeDel ? ' on' : '')} role="status">
                    {freeDel ? withFrom(t('freeDelLine'), fees.freeFrom) : <>{t('freeDelMore').replace('{n}', iqd(fees.freeFrom - total))}<br /><b>{t('xmasFeeAdded')}</b></>}
                  </p>
                )}
                {how === 'delivery' && freeRule && !whole && xmas > 0 && (
                  <p className={'modal-line small xmas-free' + (freeDel ? ' on' : '')} role="status">
                    {freeDel ? t('xmasFreeLine') : <>{t('xmasMore').replace('{n}', iqd(fees.freeFrom - xmas))}<br /><b>{t('xmasFeeAdded')}</b></>}
                  </p>
                )}
                {how === 'delivery' && xmas > 0 && <p className="modal-line small xmas-shift">{siteText('xmasShift', lang)}</p>}
                <label className="order-note">
                  <span>{t('orderNoteLabel')}</span>
                  <textarea rows={2} maxLength={300} value={staffNote} onChange={(e) => setStaffNote(e.target.value)} placeholder={t('orderNotePh')} />
                </label>
                {svc > 0 && <p className="modal-line small service-fee" dir="auto">{s('serviceFee')} <b dir="ltr">{iqd(svc)} IQD</b></p>}
                <button className="btn-pill wallet-pay" onClick={pickup}>
                  {how === 'delivery' ? t('payOnDelivery') : t('payAtPickup')} · <span className="nowrap" dir="ltr">{iqd(grand)} IQD</span>
                  <small>{how === 'delivery' ? t('payOnDeliveryHint') : t('payAtPickupHint')}</small>
                </button>
              </>
            )}
            {canWallet && FEATURES.wallet && (
              <button className="btn-pill wallet-pay" onClick={payWallet} disabled={a!.balance < grand}>
                {t('payWallet')} · <span className="nowrap" dir="ltr">{iqd(grand)} IQD</span>
                <small>{t('walletBalance')} {iqd(a!.balance)}{a!.balance < grand ? <> · <a href="#account" onClick={onClose} className="inline-link light">{t('topUpLink')}</a></> : null}</small>
              </button>
            )}
            {!a && total > 0 && FEATURES.wallet && (
              <a className="btn-pill ghost" href="#account" onClick={onClose}>{t('signInToPay')}</a>
            )}
            {note && <div className="note" role="status">{note}</div>}
          </>
        )}
        {missOpen && <MissingBox missing={missing} onOk={() => { setMissOpen(false); goToMissing(missing[0]) }} />}
      </div>
    </div>
  )
}
