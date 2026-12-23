import { nameOf } from '../menuAdmin'
import { useEffect, useState } from 'react'
import { lineKey, useCart } from '../cart'
import { useLang } from '../i18n'
import { dropsFrom } from '../fx'
import { LAST_ADD_OPT, hasEventItem, lastAddIn } from '../lastAdd'
import { LastAddRow } from './LastAddRow'

export function CartBar({ onOpen }: { onOpen: () => void }) {
  const { t } = useLang()
  const { count, total, basket } = useCart()
  const [bump, setBump] = useState(false)

  // little hop every time something lands in the order
  useEffect(() => {
    if (count === 0) return
    setBump(true)
    const id = setTimeout(() => setBump(false), 600)
    return () => clearTimeout(id)
  }, [count])
  // the bar floats over the page: while it shows, the page gets room at the bottom so the last menu sections can scroll
  // above it (Mars staff, 2026-11-09: Sandwiches & Salads could not be reached with something in the basket)
  useEffect(() => {
    document.body.classList.toggle('has-cart-bar', count > 0)
    return () => document.body.classList.remove('has-cart-bar')
  }, [count])

  if (count === 0) return null
  return (
    <button className={'cart-bar' + (bump ? ' bump' : '')} onClick={onOpen}>
      <span className="cart-count">{count}</span>
      <span className="cart-bar-label">{t(basket === 'gift' ? 'viewGift' : 'viewOrder')}</span>
      <span className="cart-bar-total">
        {total.toLocaleString('en-US')} <small>IQD</small>
      </span>
    </button>
  )
}

export function CartModal({
  onClose,
  onCheckout,
}: {
  onClose: () => void
  onCheckout: () => void
}) {
  const { t, lang } = useLang()
  const { lines, setQty, clear, total, basket, add, removed } = useCart()

  return (
    <div className="modal-overlay sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-name">{t(basket === 'gift' ? 'yourGift' : 'yourOrder')}</div>

        {removed.length > 0 && <p className="cart-removed" role="status">{t('cartRemoved')} {removed.map((n) => nameOf(n, lang)).join(', ')}</p>}
        <div className="cart-lines">
          {lines.map((l) => {
            const key = lineKey(l)
            return (
              <div key={key} className="cart-line">
                <div className="cart-line-main">
                  <span className="cart-line-name">{nameOf(l.name, lang)}</span>
                  {l.size && <span className="cart-line-size">{l.size}</span>}
                  {l.opts?.length ? <span className="cart-line-opts">{l.opts.join(', ')}</span> : null}
                </div>
                <div className="qty-row small">
                  <button className="qty-btn" onClick={() => setQty(key, l.qty - 1)}>
                    &minus;
                  </button>
                  <span className="qty-val">{l.qty}</span>
                  <button className="qty-btn" onClick={() => setQty(key, l.qty + 1)}>
                    +
                  </button>
                </div>
                <span className="cart-line-price">
                  {(l.price * l.qty).toLocaleString('en-US')}
                </span>
              </div>
            )
          })}
        </div>

        {/* an item already in the basket is not offered again (owner, 2026-12-21), in any size or at any price */}
        {basket === 'order' && lines.length > 0 && (lastAddIn('events') || !hasEventItem(lines.map((l) => l.name))) && <LastAddRow edge taken={lines.map((l) => l.name)} onAdd={(p) => add({ name: p.it.name, size: p.size, price: p.now, base: p.now, ...(p.now < p.was && { opts: [LAST_ADD_OPT], deal: 'last' as const }) }, 1)} />}

        <div className="cart-total">
          <span>{t('total')}</span>
          <span>
            {total.toLocaleString('en-US')} <small>IQD</small>
          </span>
        </div>

        <button
          className="add-btn"
          disabled={lines.length === 0}
          onClick={(e) => {
            dropsFrom(e.currentTarget, '#80bfe9', 22, 1.3)
            onCheckout()
          }}
        >
          {t(basket === 'gift' ? 'sendGiftBtn' : 'placeOrder')}
        </button>
        {/* See the menu next to Clear order (owner, 2026-09-28): back to the menu to add more */}
        <div className="cart-links">
          <a className="cart-clear" href="#menu" onClick={onClose}>{t('seeMenu')}</a>
          <button className="cart-clear" onClick={() => { clear(); onClose() }}>
            {t('clearOrder')}
          </button>
        </div>
      </div>
    </div>
  )
}
