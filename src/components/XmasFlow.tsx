import { isSock } from '../shop'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../i18n'
import { iqd } from '../account'
import { useCart } from '../cart'
import { MENU } from '../menu'
import type { MenuItem } from '../menu'
import { nameOf, photoOf, photoStyle } from '../menuAdmin'
import { defaultPicks, groupsFor, summary } from '../customize'
import { openCheckout } from '../bus'
import { XMAS_CATS, xmasTotal } from '../christmas'
import { feesFor } from '../staff/store'
import { siteText } from '../siteText'
import { withFrom } from '../serviceFee'

/*
 * The Christmas Collection window (owner, 2026-12-08: "opens a window just like positive hours, show the Christmas
 * Collection, with an indicator below like loading: when the user chooses an item the bar approaches the 6000 IQD free
 * delivery"). Kirkuk's Christmas slide opens it. The customer counts the items up and down; the bar under the list fills
 * with what the basket already holds of the collection plus what is picked here, and turns green at 6,000 IQD. "Add to
 * basket" puts the picks in the basket (each with its usual default choices) and opens the checkout, where delivery
 * shows as free (OrderModal, christmas.ts). Under 6,000 the order still goes through, with the delivery fee added
 * (owner, 2026-12-08); the order says which, for the staff card and the receipt.
 * The socks (owner, 2026-12-08): a customer who picked no Mars Christmas Socks (here or already in the basket) sees them
 * once more after "Add to basket", as a step of their own; one who picked socks goes straight to the checkout.
 */
const priceOf = (it: MenuItem) => (Array.isArray(it.price) ? it.price[0] : it.price)
const isSocks = isSock

export function XmasFlow({ onClose }: { onClose: () => void }) {
  const { t, lang } = useLang()
  const { lines, add } = useCart()
  const items = (MENU.find((c) => XMAS_CATS.includes(c.id))?.items ?? []).filter((i) => !i.hidden)
  const [qty, setQty] = useState<Record<string, number>>({})
  const [step, setStep] = useState<'pick' | 'socks'>('pick')
  const socks = items.filter((i) => isSocks(i.name) && !i.soldOut)
  const socksN = socks.reduce((n, it) => n + (qty[it.name] ?? 0), 0)
  const socksPrice = socks.reduce((n, it) => n + (qty[it.name] ?? 0) * priceOf(it), 0)
  const set = (name: string, n: number) => setQty((q) => ({ ...q, [name]: Math.max(0, Math.min(20, n)) }))
  const picked = items.reduce((n, it) => n + (qty[it.name] ?? 0) * priceOf(it), 0)
  const count = Object.values(qty).reduce((a, b) => a + b, 0)
  const sum = xmasTotal(lines) + picked // the collection already in the basket counts too
  // the branch's free-delivery amount (Dashboard → Website); with free delivery switched off the bar is not shown
  const fees = feesFor()
  const FROM = fees.freeFrom, bar = fees.freeOn && FROM > 0
  const left = Math.max(0, FROM - sum)
  const pct = Math.min(100, Math.round((sum / (FROM || 1)) * 100))
  const finish = () => {
    for (const it of items) {
      const n = qty[it.name]
      if (!n) continue
      const groups = groupsFor(it, lang)
      add({ name: it.name, size: it.sizes?.[0], price: priceOf(it), base: priceOf(it), opts: summary(defaultPicks(groups), groups) }, n) // `base`: the basket follows a later price change
    }
    onClose()
    openCheckout()
  }
  // no socks picked and none in the basket: the socks step first
  const go = () => (step === 'pick' && socks.length && !socksN && !lines.some((l) => isSocks(l.name)) ? setStep('socks') : finish())
  const stepper = (it: MenuItem, n: number) => (
    <span className="xmas-stepper">
      <button type="button" onClick={() => set(it.name, n - 1)} disabled={!n} aria-label={`− ${nameOf(it.name, lang)}`}>−</button>
      <b aria-live="polite">{n}</b>
      <button type="button" onClick={() => set(it.name, n + 1)} aria-label={`+ ${nameOf(it.name, lang)}`}>+</button>
    </span>
  )

  return createPortal(
    <div className="modal-overlay combo-overlay" onClick={onClose}>
      <div className="combo xmas-flow" role="dialog" aria-modal="true" aria-labelledby="xmas-title" onClick={(e) => e.stopPropagation()}>
        <header className="combo-head">
          <div>
            <p className="combo-eyebrow">{step === 'socks' ? t('socksEyebrow') : bar ? withFrom(t('xmasEyebrow'), FROM) : ''}</p>
            <h2 id="xmas-title">{step === 'socks' ? t('socksTitle') : t('xmasTitle')}</h2>
          </div>
          <button type="button" className="combo-close" onClick={onClose} aria-label={t('close')}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>

        {step === 'socks' ? (
          <div className="combo-body xmas-socks">
            <p className="xmas-socks-lead">{t('socksLead')}</p>
            <ul className="xmas-socks-grid">
              {socks.map((it) => {
                const n = qty[it.name] ?? 0
                const pic = photoOf(it.name)
                return (
                  <li key={it.name} className={n ? 'on' : ''}>
                    <span className="xmas-socks-pic" aria-hidden="true">{pic && <img src={pic} alt="" loading="lazy" style={photoStyle(it.name)} />}</span>
                    <b>{nameOf(it.name, lang)}</b>
                    <small dir="ltr">{iqd(priceOf(it))} IQD</small>
                    {stepper(it, n)}
                  </li>
                )
              })}
            </ul>
            <p className="xmas-socks-gift">{t('socksGift')}</p>
          </div>
        ) : (
        <div className="combo-body">
          <ul className="combo-more-items xmas-items">
            {items.map((it) => {
              const n = qty[it.name] ?? 0
              const pic = photoOf(it.name)
              return (
                <li key={it.name} className={(it.soldOut ? 'out' : '') + (n ? ' on' : '')}>
                  <span className="combo-tile" aria-hidden="true">{pic && <img src={pic} alt="" loading="lazy" style={photoStyle(it.name)} />}</span>
                  <span className="combo-more-name"><b>{nameOf(it.name, lang)}</b><small dir="ltr"> {iqd(priceOf(it))} IQD</small></span>
                  {it.soldOut ? (
                    <span className="xmas-out">{t('soldOut')}</span>
                  ) : (
                    stepper(it, n)
                  )}
                </li>
              )
            })}
          </ul>
        </div>
        )}

        <footer className="combo-foot xmas-foot">
          {step === 'pick' && <p className="xmas-shift">{siteText('xmasShift', lang)}</p>}{/* owner, 2026-12-08: always in view, above the bar */}
          {bar && <div className={'xmas-progress' + (left ? '' : ' done')}>
            <div className="xmas-bar" role="progressbar" aria-valuemin={0} aria-valuemax={FROM} aria-valuenow={Math.min(sum, FROM)} aria-label={withFrom(t('xmasFreeDelivery'), FROM)}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <p className="xmas-progress-text">
              <span>
                {left ? t('xmasMore').replace('{n}', iqd(left)) : t('xmasFreeLine')}
                {left > 0 && count > 0 && <b className="xmas-fee-note">{t('xmasFeeAdded')}</b>}
              </span>
              <small dir="ltr">{left ? `${iqd(sum)} / ${iqd(FROM)} IQD` : `${iqd(sum)} IQD`}</small>{/* past 6,000 the real total (owner, 2026-12-08) */}
            </p>
          </div>}
          {step === 'socks' ? (
            <>
              <button type="button" className="combo-next" disabled={!socksN} onClick={finish}>
                {t('socksAdd')}{socksN > 0 && <> · <span dir="ltr">+{iqd(socksPrice)} IQD</span></>}
              </button>
              <button type="button" className="xmas-skip" onClick={finish}>{t('socksSkip')}</button>
            </>
          ) : (
            <button type="button" className="combo-next" disabled={!count} onClick={go}>
              {t('xmasAdd')}{count > 0 && <> · <span dir="ltr">{iqd(picked)} IQD</span></>}
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  )
}
