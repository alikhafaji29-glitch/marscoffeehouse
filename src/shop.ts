// Mars Shop (owner, 2026-12-10: "enable mars store, add the socks to it, delete it from menu"): the shop's products are
// real menu items, so staff keep their price, photo and stock in the dashboard as before. They stay in the database
// (orders, stock and the Christmas window's socks step keep working) but the menu itself no longer lists them.
import { MENU } from './menu'
import type { MenuItem } from './menu'
import { nameOf } from './menuAdmin'

/** an item that belongs in Mars Shop: the Mars socks, by any of their names */
export const isShopItem = (name: string) => /sock|جوارب|گۆرەوی/i.test(name) || /sock/i.test(nameOf(name, 'en'))

/** the branch's shop products, each once, in menu order (an item the branch does not sell is left out) */
export function shopItems(): MenuItem[] {
  const seen = new Set<string>()
  return MENU.flatMap((c) => c.items).filter((i) => !i.hidden && isShopItem(i.name) && !seen.has(i.name) && !!seen.add(i.name))
}
