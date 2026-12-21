// "Add to your order" (owner, 2026-12-21: "when customer finishes his order last thing appears to add to the basket, he
// can turn it on or off from staff's page ... showing the real price of the item scratched, and the new price after
// discount, the staff can turn the discount on and off, and write the price after discount"): a row of items at the
// bottom of the Your order sheet. Staff choose the items per branch (Dashboard → Website); each has its own discount
// switch and price. A discounted line carries LAST_ADD_OPT, so it stays apart from the same item at its menu price and
// staff see on the order why it costs less.
import { MENU } from './menu'
import type { MenuItem } from './menu'
import { activeEvents, settingsFor } from './staff/store'

export const LAST_ADD_OPT = 'Special price'
export interface LastAddPick { it: MenuItem; size?: string; was: number; now: number }

/** the price a discount may take: under the menu price and above zero; anything else leaves the menu price */
export const dealPrice = (was: number, deal?: boolean, price?: number) => (deal && price && price > 0 && price < was ? Math.round(price) : was)

/** staff's two extra places for the row (owner, 2026-12-21: "make it optional in staff's page, to turn it on on positive hours
 *  menu, events"): the Positive Hours details, and a basket that holds an item of a running event */
export const lastAddIn = (place: 'positive' | 'events') => !!settingsFor().lastAdd?.[place]
export const hasEventItem = (names: string[]) => { const ev = new Set(activeEvents().flatMap((e) => e.items)); return names.some((n) => ev.has(n)) }

/** what the sheet offers: staff's items in their order, each at its smallest size; one the branch does not sell or has out of stock is left out */
export function lastAddItems(): LastAddPick[] {
  const set = settingsFor().lastAdd
  if (!set?.on || !set.items?.length) return []
  const all = MENU.flatMap((c) => c.items).filter((i) => !i.hidden && !i.soldOut)
  return set.items.flatMap((x) => {
    const it = all.find((i) => i.name === x.name)
    if (!it) return []
    const was = Array.isArray(it.price) ? it.price[0] : it.price
    return [{ it, size: it.sizes?.[0], was, now: dealPrice(was, x.deal, x.price) }]
  })
}
