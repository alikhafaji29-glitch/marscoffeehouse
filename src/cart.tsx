import { pixelAdd } from './pixel'
import { createContext, useContext, useEffect, useState } from 'react'
import { cotdFor, settingsFor, useStaff } from './staff/store'
import { ALL_ITEMS } from './menu'
import { menuReady, notSold, useMenuVersion } from './menuAdmin'
import { LAST_ADD_OPT, lastAddItems } from './lastAdd'
import type { ReactNode } from 'react'

export interface CartLine {
  name: string
  size?: string
  price: number // unit price including the chosen options
  qty: number
  opts?: string[] // customization words, e.g. ["Almond milk", "Half sweet"]
  branch?: string // the branch it was added in: its price is that branch's (a line without one counts as any branch's)
  base?: number // the part of `price` that was the item's own price when it was added (the rest is its paid options)
  deal?: 'cotd' | 'last' // `base` was a deal's price: Coffee of the day, or a "Picked for you" discount
}

export const COTD_OPT = 'Coffee of the day'
/* A basket is kept on the device for days, so each line is priced again from today's menu (2026-12-23): a price staff
 * changed, a discount they switched off and an item that went out of stock no longer reach the café as they were when
 * the line was added. Only a line that says what its own price was (`base`) is priced again; its paid options keep
 * what they cost. Returns null for an item the branch no longer sells or has out of stock. */
export function freshLine(l: CartLine): CartLine | null {
  const it = ALL_ITEMS.find((i) => i.name === l.name)
  if (!it) return l.base !== undefined && menuReady() ? null : l
  if (it.soldOut || notSold(it)) return null
  // a "Picked for you" line from before `base` was kept: its whole price was the deal's
  const line = l.base === undefined && l.opts?.length === 1 && l.opts[0] === LAST_ADD_OPT ? { ...l, base: l.price, deal: 'last' as const } : l
  if (line.base === undefined) return l
  const i = line.size && it.sizes ? it.sizes.indexOf(line.size) : 0
  const menu = Array.isArray(it.price) ? it.price[i < 0 ? 0 : i] : it.price
  let base = menu, deal = line.deal, opts = line.opts
  if (deal === 'cotd') {
    const c = cotdFor()
    if (c.on && c.items.includes(l.name) && settingsFor().pickup) base = c.price
    else { deal = undefined; opts = opts?.filter((o) => o !== COTD_OPT) }
  } else if (deal === 'last') {
    const p = lastAddItems().find((x) => x.it.name === l.name && x.size === line.size)
    if (p && p.now < p.was) base = p.now
    else { deal = undefined; opts = opts?.filter((o) => o !== LAST_ADD_OPT) }
  }
  if (base === line.base && deal === line.deal && l.base !== undefined) return l
  const { deal: _d, opts: _o, ...rest } = line
  return { ...rest, price: base + (line.price - line.base), base, ...(deal && { deal }), ...(opts?.length && { opts }) }
}
/** a basket's lines priced again; lines that became the same (a deal ended beside the same item at menu price) join */
function freshen(ls: CartLine[], branch: string, gone: string[]): CartLine[] {
  const out: CartLine[] = []
  for (const l of ls) {
    const f = l.branch && l.branch !== branch ? l : freshLine(l)
    if (!f) { gone.push(l.name); continue }
    const same = out.find((x) => x.branch === f.branch && lineKey(x) === lineKey(f))
    if (same) same.qty += f.qty
    else out.push(f === l ? l : { ...f })
  }
  return out
}

export const lineKey = (l: { name: string; size?: string; opts?: string[] }) =>
  l.name + (l.size ? ` (${l.size})` : '') + (l.opts?.length ? ` · ${l.opts.join(', ')}` : '')

const CartContext = createContext<{
  lines: CartLine[]
  add: (line: Omit<CartLine, 'qty'>, qty: number) => void
  setQty: (key: string, qty: number) => void
  clear: () => void
  count: number
  total: number
  basket: Basket // which basket the screen is working on: the customer's own order, or a gift for a friend
  removed: string[] // items taken out of the basket because the branch stopped selling them or ran out, until the next change
}>({ lines: [], add: () => {}, setQty: () => {}, clear: () => {}, count: 0, total: 0, basket: 'order', removed: [] })

export type Basket = 'order' | 'gift'
const KEYS: Record<Basket, string> = { order: 'mars-cart', gift: 'mars-gift' }
const load = (k: string): CartLine[] => { try { return JSON.parse(localStorage.getItem(k) || '[]') } catch { return [] } }

/* Two baskets with one API (owner 2026-09-14: the gift can hold several items, like an ordinary order):
 * `basket` = 'order' on the normal screens, 'gift' while the menu is in "Surprise your friend" mode. */
export function CartProvider({ basket = 'order', children }: { basket?: Basket; children: ReactNode }) {
  const [baskets, setBaskets] = useState<Record<Basket, CartLine[]>>(() => ({ order: load(KEYS.order), gift: load(KEYS.gift) }))
  // each branch has its own basket inside the same list (owner, 2026-10-22: prices differ between branches): the
  // screens see and change only the lines of the branch the customer is ordering from; the others wait for a switch back
  const branch = useStaff().customerBranch
  const mine = (l: CartLine) => !l.branch || l.branch === branch
  const lines = baskets[basket].filter(mine)
  const setLines = (fn: (ls: CartLine[]) => CartLine[]) => setBaskets((b) => ({ ...b, [basket]: [...b[basket].filter((l) => !mine(l)), ...fn(b[basket].filter(mine))] }))

  useEffect(() => {
    try {
      localStorage.setItem(KEYS.order, JSON.stringify(baskets.order))
      localStorage.setItem(KEYS.gift, JSON.stringify(baskets.gift))
    } catch { /* storage blocked or full: the basket lives for this visit only */ }
  }, [baskets])

  // priced again whenever the menu, the branch or its settings change (and once when the page opens)
  const menuVersion = useMenuVersion()
  const staff = useStaff()
  const [removed, setRemoved] = useState<string[]>([])
  useEffect(() => {
    const gone: string[] = []
    const order = freshen(baskets.order, branch, gone), gift = freshen(baskets.gift, branch, gone)
    const same = (x: CartLine[], y: CartLine[]) => x.length === y.length && x.every((l, i) => l === y[i])
    if (!same(order, baskets.order) || !same(gift, baskets.gift)) setBaskets({ order, gift })
    if (gone.length) setRemoved((r) => [...new Set([...r, ...gone])])
  }, [menuVersion, branch, staff.settings]) // eslint-disable-line react-hooks/exhaustive-deps

  const add = (line: Omit<CartLine, 'qty'>, qty: number) => {
    pixelAdd(line.name, line.price, qty)
    setRemoved([])
    setLines((ls) => {
      const key = lineKey(line)
      const existing = ls.find((l) => lineKey(l) === key)
      if (existing)
        return ls.map((l) => (lineKey(l) === key ? { ...l, qty: l.qty + qty, price: line.price, ...(line.base !== undefined && { base: line.base }) } : l))
      return [...ls, { ...line, qty, branch }]
    })
  }

  const setQty = (key: string, qty: number) => {
    setLines((ls) =>
      qty <= 0
        ? ls.filter((l) => lineKey(l) !== key)
        : ls.map((l) => (lineKey(l) === key ? { ...l, qty } : l)),
    )
  }

  const clear = () => { setRemoved([]); setLines(() => []) }
  const count = lines.reduce((n, l) => n + l.qty, 0)
  const total = lines.reduce((n, l) => n + l.price * l.qty, 0)

  return (
    <CartContext.Provider value={{ lines, add, setQty, clear, count, total, basket, removed }}>
      {children}
    </CartContext.Provider>
  )
}

export const useCart = () => useContext(CartContext)
