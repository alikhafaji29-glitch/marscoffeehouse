import { MENU } from './menu'
import type { CartLine } from './cart'

/*
 * The Christmas Collection in Kirkuk (owner, 2026-12-08): its video is the top slide from 4:00 pm to 12:00 am, and a
 * delivery order whose Christmas Collection items come to 6,000 IQD or more gets free delivery. Both end with the
 * Christmas decorations (FESTIVE_UNTIL, Iraq date).
 */
// Erbil too since 2026-12-11 (owner: "put the christmas from 4:00 to 12:00 for erbil too")
export const XMAS_BRANCHES = ['kirkuk', 'erbil']
export const isXmasBranch = (b: string) => XMAS_BRANCHES.includes(b)
// each branch's Christmas section in the staff menu: Kirkuk's "Christmas Collection", Erbil's "The Special Christmas Collection"
export const XMAS_CATS = ['c-christmas-collection', 'c-the-special-christmas-collection']
export const XMAS_FREE_FROM = 6000
export const XMAS_HOURS: [{ h: number; m: number }, { h: number; m: number }] = [{ h: 16, m: 0 }, { h: 24, m: 0 }]
export const FESTIVE_UNTIL = '2027-01-07'
export const festive = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10) <= FESTIVE_UNTIL

const catOf = (name: string) => MENU.find((c) => c.items.some((i) => i.name === name))?.id
/** what the basket holds of the Christmas Collection, in IQD (the branch's basket: its menu is the one loaded) */
export const xmasTotal = (lines: CartLine[]) => lines.reduce((n, l) => n + (XMAS_CATS.includes(catOf(l.name) ?? '') ? l.price * l.qty : 0), 0)
/** free delivery: Kirkuk or Erbil, in the season, 6,000 IQD or more of the collection */
export const xmasFree = (branch: string, lines: CartLine[]) => isXmasBranch(branch) && festive() && xmasTotal(lines) >= XMAS_FREE_FROM
