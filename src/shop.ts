// Mars Shop (owner, 2026-12-10: "enable mars store, add the socks to it, delete it from menu"): the shop's products are
// real menu items, so staff keep their price, photo and stock in the dashboard as before. They stay in the database
// (orders, stock and the Christmas window's socks step keep working) but the menu itself no longer lists them.
// Since 2026-12-12 staff choose the shop's items (Dashboard → Website); a branch that never chose keeps the socks.
import { MENU } from './menu'
import type { MenuItem } from './menu'
import { nameOf } from './menuAdmin'
import { homeFor, settingsFor } from './staff/store'
import { FEATURES } from './features'

/** the Mars socks, by any of their names (the Christmas window's socks step) */
export const isSock = (name: string) => /sock|جوارب|گۆرەوی/i.test(name) || /sock/i.test(nameOf(name, 'en'))
/** an item that belongs in Mars Shop: staff's list for the branch, else the socks. `branch`: the dashboard's; missing = the customer's */
export const isShopItem = (name: string, branch?: string) => { const own = settingsFor(branch).shopItems; return own ? own.includes(name) : isSock(name) }

/** Mars Shop shows on Home: the feature is on, the branch has not switched the section off, and it has products */
export const shopOn = () => FEATURES.shop && !homeFor().off.includes('shop') && shopItems().length > 0

/** the branch's shop products, each once: in staff's order, else in menu order (an item the branch does not sell is left out) */
export function shopItems(): MenuItem[] {
  const all = MENU.flatMap((c) => c.items).filter((i) => !i.hidden)
  const own = settingsFor().shopItems
  if (own) return own.map((n) => all.find((i) => i.name === n)).filter((x): x is MenuItem => !!x)
  const seen = new Set<string>()
  return all.filter((i) => isSock(i.name) && !seen.has(i.name) && !!seen.add(i.name))
}
