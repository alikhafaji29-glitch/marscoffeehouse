import { useSyncExternalStore } from 'react'
import { ALL_ITEMS as ITEMS, ORDER_MENU, SEASON_PICKS } from '../menu'
import type { MenuItem } from '../menu'
import type { Lang } from '../i18n'
import { POSITIVE_HOURS } from '../components/useCountdown'
import { backendOn, getClient } from '../backend'

/*
 * Everything the staff dashboard sets apart from the menu itself (prices, stock, tags, descriptions, nutrition are
 * menuAdmin.ts): the branch, how orders reach the staff, events, offers and the warehouse. Modelled on the live Mars admin panel
 * (owner's screenshots, 2026-10-02). DEMO: one object in this browser (`mars-staff-data`); other tabs follow
 * through the `storage` event. The real version keeps the same shapes in backend tables.
 * The website follows: the branch list, Delivery / Pickup at checkout, the Positive Hours window and price,
 * and the New Season section (the active event).
 * Each branch's settings and offers also live in the database (`branch_config`, owner 2026-10-22: "each branch
 * unique"): staff changes are sent there, and every page reads them with the menu (menuAdmin.ts), so customers get
 * the branch's own Positive Hours, delivery / pickup and WhatsApp number. This device's copy is the cache.
 */
export type L3 = { en: string; ar: string; ku: string }
export const l3 = (en = '', ar = '', ku = ''): L3 => ({ en, ar, ku })

/** a branch: its id (also its folder and its key in every table), its names, and whether customers can choose it */
export interface Branch { id: string; name: string; names: L3; active: boolean; sort: number }
/** the branches. A live list: the owner adds branches in the dashboard and menuAdmin.ts rewrites this in place
 *  (from the database, or from this device in the demo), so read it when needed, do not copy it */
export const BRANCHES: Branch[] = [
  { id: 'erbil', name: 'Erbil', names: l3('Erbil', 'أربيل', 'هەولێر'), active: true, sort: 1 },
  { id: 'kirkuk', name: 'Kirkuk', names: l3('Kirkuk', 'كركوك', 'کەرکووک'), active: true, sort: 2 },
]
export type BranchId = string
export const branchName = (id?: string) => BRANCHES.find((b) => b.id === id)?.name ?? BRANCHES[0].name
/** a branch's name in the customer's language */
export const branchLabel = (id: string, lang: keyof L3) => { const b = BRANCHES.find((x) => x.id === id); return b?.names[lang] || b?.name || id }

/** Coffee of the day (owner, 2026-10-22): a Home slide; any of `items` at one price for its smallest size */
export interface Cotd { on: boolean; price: number; items: string[] }
export const COTD_DEFAULT: Cotd = { on: true, price: 3500, items: ['Americano', 'Espresso', 'Turkish Coffee', 'Filter Coffee'] } // 3,500 for now; the owner's order (2026-10-23)
export interface Driver { name: string; phone: string; lang?: Lang; share?: CourierShare; links?: MapLinks }
/** how the customer's location goes in the driver's WhatsApp message (owner, 2026-11-06): missing = the pin (cannot be
 *  forwarded); a company that forwards to its drivers gets links instead (template mars_order_links) */
export type MapLinks = 'both' | 'google' | 'waze' // lang: the WhatsApp message's language (owner, 2026-10-25); missing = the dashboard's
/** what a delivery company keeps of each delivered order (owner, 2026-10-28: "put it as an option"): a fixed amount, a
 *  percentage of what the customer paid, or the delivery fee on the order; the Deliveries report works it out */
// kind 'both' (owner, 2026-10-29: "a company may take a fixed amount + a percentage"): `value` IQD plus `pct` % of the order
export interface CourierShare { kind: 'fixed' | 'pct' | 'fee' | 'both'; value: number; pct?: number }
/** a flavour of the branch's list (Dashboard → Flavours, owner 2026-10-26): `id` is the English name it was made with and
 *  never changes (items and orders keep it); `name` is what customers see; `out` = out of stock, hidden on item pages */
export interface FlavourDef { id: string; name: L3; out?: boolean }
/** where a branch's shop is (owner, 2026-10-27; Kirkuk has two shops): where delivery routes start */
export interface Shop { name: string; lat: number; lng: number }
/* Dashboard → Website (owner, 2026-12-12: "we need more control on staff page"): what was fixed in the site's code is
 * the branch's own setting. A branch that never saved one keeps what the code did (feesFor, xmasFor, homeFor below). */
/** service: IQD on every order but a combo, 0 = none; free delivery from `freeFrom` IQD of the whole order ('all') or of
 *  the Christmas Collection only ('xmas'); under it the usual delivery fee is added */
export interface FeeSet { service: number; freeOn: boolean; freeFrom: number; freeScope: 'all' | 'xmas' }
/** the Christmas Collection's top slide: on, and from when to when each day (HH:MM; an end at or before the start = midnight) */
export interface XmasSet { on: boolean; start: string; end: string }
export type HomeSec = 'events' | 'shop' | 'cotd' | 'build'
/** Home's sections under the top slide: their order, and the ones switched off */
export interface HomeSet { order: HomeSec[]; off: HomeSec[] }
/** staff's own video or photo for a top slide (owner, 2026-12-12: "add the three most useful"). `src`: a video's path in the
 *  `site` bucket or a photo's in `menu` (the demo build keeps an address of this device); `poster`: a video's still frame */
export interface SlideMedia { kind: 'video' | 'image'; src: string; poster?: string }
export type SlideId = 'positive' | 'xmas' | 'night'
export const SLIDE_IDS: SlideId[] = ['positive', 'xmas', 'night']
/** a slide's two cuts: tall for phones, wide for computers; one alone is used for both */
export type SlideSet = { phone?: SlideMedia; wide?: SlideMedia }
/** the site's sentences staff may reword (their keys in i18n.tsx); a language left empty keeps the site's own words */
export const SITE_TEXTS = ['greatDay', 'xmasFreeDelivery', 'xmasShift', 'giftSocks', 'lastAddTitle'] as const // lastAddTitle: the heading of the Picked for you row (2026-12-21)
export type SiteText = (typeof SITE_TEXTS)[number]
export interface Settings { reach: 'dashboard' | 'whatsapp'; whatsapp: string; delivery: boolean; pickup: boolean; lead?: number; cotd?: Cotd; events?: EventX[]; drivers?: Driver[]; paused?: boolean; pauseMsg?: L3; flavours?: FlavourDef[]; phone?: string; shops?: Shop[]; fees?: Partial<FeeSet>; xmas?: Partial<XmasSet>; home?: Partial<HomeSet>; shopItems?: string[]; lastAdd?: LastAddSet; slides?: Partial<Record<SlideId, SlideSet>>; texts?: Partial<Record<SiteText, L3>>; roles?: Partial<Record<StaffRole, Partial<Record<Right, boolean>>>> } // phone: the number customers call (owner, 2026-10-27; in the location-request WhatsApp message; also gets the 10-minute waiting-order alert, server: order-alert) // paused: no new orders, pauseMsg: the apology customers see (owner, 2026-10-26) // lead: minutes before a timed order's time that it moves from Later to Active (LEAD_MIN when missing)
/** title / eyebrow: the Home section's heading and the small line above it (empty = the site's own words);
 *  photos: an item's own card picture on Home (its path in the `menu` bucket; the demo build keeps the picture itself) */
// poster: staff's poster for the event's Home section (its path in the `menu` bucket); noPoster: the section opens with its items
export interface EventX { id: string; name: L3; theme: string; desc: L3; promo: L3; items: string[]; active: boolean; title?: L3; eyebrow?: L3; photos?: Record<string, string>; poster?: string; noPoster?: boolean }
/** the row of items at the bottom of the Your order sheet (2026-12-21): on / off, and per item a discount switch and the price after it */
// positive: also on the Positive Hours details; events: also when the basket holds an item of a running event (both off until staff switch them on)
export interface LastAddSet { on?: boolean; positive?: boolean; events?: boolean; items?: { name: string; deal?: boolean; price?: number }[] }
// skip: items of the chosen categories left out of the step (owner, 2026-10-26: whole categories, then untick items)
export interface OfferGroup { id: string; label: L3; pick: number; mode: 'cats' | 'items'; cats: string[]; items: string[]; skip?: string[] }
export interface Offer {
  id: string; name: L3; slug: string; price: number; start: string; end: string // HH:MM, local time, daily
  freeDelivery: boolean; feeOn: boolean; fee: number; sizes: boolean; sub: L3; fine: L3; groups: OfferGroup[]; active: boolean
  // with sizes on: what each size up costs on top of the combo price (owner, 2026-12-06: "plus size for positive hours, the
  // default is 14 oz, if customer chooses 18 oz, 1000+ IQD will be added"); 0 or missing = a free upgrade, as before
  sizeUp?: number
}
export interface Ingredient { id: string; name: string; unit: string; cost: number; stock: number; low: number }
export type Recipe = { ing: string; qty: number }[]
export const NUTRIENTS = ['energy', 'fat', 'satFat', 'carbs', 'sugar', 'fibre', 'protein', 'salt', 'caffeine'] as const
export type Nutrient = (typeof NUTRIENTS)[number]
export type Nutrition = Partial<Record<Nutrient, number>>

export interface StaffData {
  branch: BranchId // the branch the dashboard is looking at
  customerBranch: BranchId // the branch picked on the Order screen
  seasonSet?: number // 3 = the saved New Season list was moved to Pink + / Kakaw Crunch / Carrot Cake (2026-10-22)
  branchChosen?: boolean // the customer chose it (the first-visit question, a /kirkuk link, or the Order screen's list)
  settings: Record<BranchId, Settings> // a branch without an entry has NO_SETTINGS
  events: EventX[]
  offers: Record<BranchId, Offer[]> // per branch (owner, 2026-10-22); a branch without an entry has none
  ingredients: Ingredient[]
  recipes: Record<string, Recipe>
  visits: Record<string, Record<string, number>> // day (YYYY-MM-DD) → source → visits
}

export const THEMES = [
  { id: 'spring', name: 'Spring Bloom', color: '#e0336e' },
  { id: 'summer', name: 'Summer Sun', color: '#dc8638' },
  { id: 'autumn', name: 'Autumn Spice', color: '#935b25' },
  { id: 'winter', name: 'Winter Sky', color: '#4d97cf' },
]

const NO_SETTINGS: Settings = { reach: 'dashboard', whatsapp: '', delivery: true, pickup: true }
const KEY = 'mars-staff-data'
const SANDWICHES = ['Turkey Sandwich (Lightly Spiced)', 'Halloumi Sandwich', 'Caesar Sandwich'].filter((n) => ITEMS.some((i) => i.name === n))
const DRINK_CATS = ['coffeeMore', 'coffeeMilk', 'coldCoffee', 'matcha', 'mojito', 'refreshers']

const defaults = (): StaffData => ({
  branch: 'erbil',
  customerBranch: 'erbil',
  settings: {
    erbil: { reach: 'dashboard', whatsapp: '', delivery: true, pickup: true },
    kirkuk: { reach: 'dashboard', whatsapp: '', delivery: true, pickup: true },
  },
  events: [{
    id: 'season', name: l3('New Season', 'جديد الموسم', 'نوێی ئەم وەرزە'), theme: 'summer',
    desc: l3('The drinks of the season, for a short time.', 'مشروبات الموسم، لفترة محدودة.', 'خواردنەوەکانی ئەم وەرزە، بۆ ماوەیەکی کورت.'),
    promo: l3(), items: [...SEASON_PICKS], active: true,
  }],
  offers: Object.fromEntries(['erbil', 'kirkuk'].map((b) => [b, [positiveDefault()]])),
  ingredients: [],
  recipes: {},
  visits: {},
})
/** the Positive Hours offer a branch starts with, until staff change it */
const positiveDefault = (): Offer => ({
    id: 'positive', name: l3('Positive Hours', 'ساعات إيجابية', 'کاتژمێرە ئەرێنییەکان'), slug: 'positive-hours', price: 5500,
    start: '07:30', end: '12:00', freeDelivery: true, feeOn: false, fee: 1000, sizes: false,
    sub: l3('One sandwich + one drink, free delivery', 'ساندويتش واحد + مشروب واحد، مع توصيل مجاني', 'یەک ساندویچ + یەک خواردنەوە، بە گەیاندنی بەخۆڕایی'),
    fine: l3(), active: true,
    groups: [
      { id: 'g1', label: l3('Sandwich', 'ساندويتش', 'ساندویچ'), pick: 1, mode: 'items', cats: [], items: SANDWICHES },
      { id: 'g2', label: l3('Drink', 'مشروب', 'خواردنەوە'), pick: 1, mode: 'cats', cats: DRINK_CATS, items: [] },
    ],
})

function load(): StaffData {
  const d = defaults()
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<StaffData> | null
    if (raw && typeof raw === 'object') {
      // offers were one list for every branch until 2026-10-22: each branch starts from that list
      const offers = Array.isArray(raw.offers) ? Object.fromEntries(Object.keys(d.offers).map((b) => [b, raw.offers as unknown as Offer[]])) : { ...d.offers, ...raw.offers }
      // New Season became Pink + and Kakaw Crunch on 2026-10-22 (owner): a device's saved season list is replaced once
      const events = raw.seasonSet === 3 || !Array.isArray(raw.events) ? raw.events : raw.events.map((e) => e.id === 'season' ? { ...e, items: [...SEASON_PICKS] } : e)
      return { ...d, ...raw, events: events ?? d.events, seasonSet: 3, settings: { ...d.settings, ...raw.settings }, offers }
    }
  } catch { /* no storage or bad data: the defaults */ }
  return d
}

let state: StaffData = load()
let version = 0
const listeners = new Set<() => void>()
const hm = (s: string) => { const [h, m] = s.split(':').map(Number); return { h: h || 0, m: m || 0 } }
const season = ORDER_MENU.find((c) => c.id === 'season')

/** writes the dashboard's choices onto what the website reads */
function apply() {
  const list = offersFor()
  const offer = list.find((o) => o.id === 'positive') ?? list[0]
  if (offer) { POSITIVE_HOURS[0] = hm(offer.start); POSITIVE_HOURS[1] = hm(offer.end) }
  refreshSeason()
  version++
  listeners.forEach((fn) => fn())
}
/** the New Season section = the running events' items, each once (menuAdmin.ts asks again when staff add an item an
 *  event names); several events may run since 2026-12-10 */
export function refreshSeason() {
  const names = [...new Set(activeEvents().flatMap((e) => e.items))]
  if (season) season.items = names.map((n) => ITEMS.find((i) => i.name === n)).filter((x): x is MenuItem => !!x)
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* ignore */ }
  apply()
}
apply()
// the old site's addresses (marscoffeehouse.com/erbil, /kirkuk) open that branch: the choice is made and the address
// becomes the site's own (owner, 2026-10-22)
if (typeof location !== 'undefined') {
  const path = location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase()
  const b = BRANCHES.find((x) => x.id === path && x.active)
  if (b) {
    state = { ...state, customerBranch: b.id, branchChosen: true }
    save()
    history.replaceState(null, '', '/' + location.search + location.hash)
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { state = load(); apply() } })
}

/** the dashboard's data; re-renders the caller on every change */
export function useStaff(): StaffData {
  useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn) }, () => version)
  return state
}
export const staffData = () => state
/** told after every change (menuAdmin.ts: the branch being looked at may have changed) */
export function subscribeStaff(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } }
export function update(fn: (s: StaffData) => Partial<StaffData>) {
  const before = state
  state = { ...state, ...fn(state) }
  save()
  // a branch's settings or offers changed here: send them to the database (only staff of that branch may)
  if (backendOn) for (const b of new Set([...Object.keys(before.settings), ...Object.keys(state.settings), ...Object.keys(before.offers), ...Object.keys(state.offers)])) {
    const was = (before.settings[b] ?? {}) as unknown as Record<string, unknown>, now = (state.settings[b] ?? {}) as unknown as Record<string, unknown>
    const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((k) => JSON.stringify(was[k]) !== JSON.stringify(now[k]))
    const offers = JSON.stringify(before.offers[b]) !== JSON.stringify(state.offers[b])
    if (keys.length || offers) sendConfig(b, keys, offers)
  }
}

/* ---- the branches' settings and offers in the database ---- */
/* Only what changed here is sent (2026-12-23). A save used to send this device's whole copy of the branch's settings
 * and offers, so a change another device made in the last minute (drivers, fees, a role's rights, an offer) was written
 * over by an unrelated one from here. Now the database's row is read first and only the changed settings (and the
 * offers, when they changed) are laid over it. A save the database refuses is shown and this device reads the row back. */
const pending = new Map<BranchId, number>() // branch → timer of a change still to send; the database's copy waits
const changed = new Map<BranchId, { keys: Set<string>; offers: boolean }>() // what that change touched
let saveFailed = false
/** the last settings change could not be saved (the dashboard shows it until one saves) */
export const configSaveFailed = () => saveFailed
const failed = (on: boolean) => { if (saveFailed !== on) { saveFailed = on; apply() } }
function sendConfig(b: BranchId, keys: string[], offers: boolean) {
  const c = changed.get(b) ?? { keys: new Set<string>(), offers: false }
  keys.forEach((k) => c.keys.add(k)); c.offers ||= offers
  changed.set(b, c)
  clearTimeout(pending.get(b))
  const id = window.setTimeout(() => {
    void (async () => {
      const last = () => pending.get(b) === id // no newer change of this branch is waiting
      const sb = await getClient()
      const { data } = (await sb?.auth.getSession()) ?? { data: null }
      if (!sb || !data?.session || data.session.user.is_anonymous) { if (last()) pending.delete(b); changed.delete(b); return } // not staff: this device only
      changed.delete(b)
      const cur = await sb.from('branch_config').select('settings,offers').eq('branch', b).maybeSingle()
      const row = cur.data as { settings: Record<string, unknown> | null; offers: Offer[] | null } | null
      const mine = (state.settings[b] ?? NO_SETTINGS) as unknown as Record<string, unknown>
      let error = cur.error
      if (!error && !row) error = (await sb.from('branch_config').upsert({ branch: b, settings: mine, offers: state.offers[b] ?? [] }, { onConflict: 'branch' })).error
      else if (!error && row) {
        const settings = { ...(row.settings ?? {}) }
        for (const k of c.keys) { if (mine[k] === undefined) delete settings[k]; else settings[k] = mine[k] }
        error = (await sb.from('branch_config').update({ settings, offers: c.offers ? state.offers[b] ?? [] : row.offers ?? [] }).eq('branch', b)).error
      }
      if (error) console.warn('[backend] branch settings not saved:', error.message)
      failed(!!error)
      // what the database holds now (another device's changes, or the old value after a refused save) comes back here
      const back = last() ? await sb.from('branch_config').select('branch,settings,offers').eq('branch', b).maybeSingle() : null
      if (!last()) return
      pending.delete(b)
      if (back && !back.error && back.data) applyRow(back.data as { branch: BranchId; settings: Partial<Settings>; offers: Offer[] })
    })()
  }, 600)
  pending.set(b, id)
}
const toRow = (b: BranchId) => ({ branch: b, settings: state.settings[b] ?? NO_SETTINGS, offers: state.offers[b] ?? [] })
let remoteBranches = new Set<BranchId>()
function applyRow(r: { branch: BranchId; settings: Partial<Settings>; offers: Offer[] }) {
  const settings = { ...state.settings, [r.branch]: { ...NO_SETTINGS, ...r.settings } }
  const offers = Array.isArray(r.offers) ? { ...state.offers, [r.branch]: r.offers } : state.offers
  if (JSON.stringify(settings) === JSON.stringify(state.settings) && JSON.stringify(offers) === JSON.stringify(state.offers)) return
  state = { ...state, settings, offers }
  save()
}

/* The settings only staff need (2026-12-23): the delivery companies (names, phones, shares) and each role's rights.
 * Pages read the public copy (the branch_settings view), which leaves them out; a signed-in staff device reads the
 * whole row with its own session. */
const PRIVATE = ['drivers', 'roles'] as const
let staffConfig = false // this device read the whole rows as staff
export async function readStaffConfig(): Promise<void> {
  const sb = await getClient()
  const { data } = (await sb?.auth.getSession()) ?? { data: null }
  if (!sb || !data?.session || data.session.user.is_anonymous) { staffConfig = false; return }
  const res = await sb.from('branch_config').select('branch,settings,offers')
  if (res.error) return
  staffConfig = true
  for (const r of res.data as { branch: BranchId; settings: Partial<Settings>; offers: Offer[] }[]) if (!pending.has(r.branch)) applyRow(r)
}
/** this device has been a staff device this visit (the menu's reader then asks for the whole rows again) */
export const isStaffConfig = () => staffConfig
/** the database's settings and offers (read with the menu): they replace this device's copy, except a branch whose
 *  change from here is still on its way */
export function applyRemoteConfig(rows: { branch: BranchId; settings: Partial<Settings>; offers: Offer[] }[]) {
  remoteBranches = new Set(rows.map((r) => r.branch))
  const settings = { ...state.settings }
  const offers = { ...state.offers }
  for (const r of rows) {
    if (pending.has(r.branch)) continue
    // the public copy has no delivery companies or role rights (PRIVATE): a signed-in staff device keeps its own
    const mine = (staffConfig ? state.settings[r.branch] ?? {} : {}) as Partial<Settings>
    const kept = Object.fromEntries(PRIVATE.filter((k) => !(k in r.settings) && mine[k] !== undefined).map((k) => [k, mine[k]]))
    settings[r.branch] = { ...NO_SETTINGS, ...r.settings, ...kept }
    if (Array.isArray(r.offers)) offers[r.branch] = r.offers
  }
  if (JSON.stringify(settings) === JSON.stringify(state.settings) && JSON.stringify(offers) === JSON.stringify(state.offers)) return
  state = { ...state, settings, offers }
  save()
}
/** staff signed in: a branch they run that has no settings in the database yet gets this device's (the first time) */
export async function seedConfig(branch: BranchId | null) {
  const sb = await getClient()
  if (!sb) return
  const { data, error } = await sb.from('branch_config').select('branch')
  if (error) return
  const have = new Set((data as { branch: string }[]).map((r) => r.branch))
  remoteBranches = have
  const mine = branch ? [branch] : BRANCHES.map((b) => b.id)
  const missing = mine.filter((b) => !have.has(b))
  if (missing.length) {
    const { error: e } = await sb.from('branch_config').upsert(missing.map(toRow), { onConflict: 'branch', ignoreDuplicates: true })
    if (e) console.warn('[backend] branch settings not set up:', e.message)
  }
}
export const configInDatabase = (b: BranchId) => remoteBranches.has(b)
export const uid = () => Math.random().toString(36).slice(2, 9)

/* ---- what the website asks ---- */
export const customerBranch = () => state.customerBranch
export const setCustomerBranch = (b: BranchId) => update(() => ({ customerBranch: b, branchChosen: true }))
export const settingsFor = (b: BranchId = state.customerBranch): Settings => state.settings[b] ?? NO_SETTINGS
export const cotdFor = (b: BranchId = state.customerBranch): Cotd => settingsFor(b).cotd ?? COTD_DEFAULT
/** a branch's fees. Until staff save their own: Erbil 500 IQD service fee and free delivery from 6,000 IQD of the order
 *  (owner, 2026-12-11), Kirkuk no service fee and free delivery from 6,000 IQD of the Christmas Collection (2026-12-08).
 *  The database sets the same service fee on every order (orders_service_fee reads these settings). */
export const feesFor = (b: BranchId = state.customerBranch): FeeSet => ({
  ...(b === 'erbil' ? { service: 500, freeOn: true, freeFrom: 6000, freeScope: 'all' as const } : { service: 0, freeOn: b === 'kirkuk', freeFrom: 6000, freeScope: 'xmas' as const }),
  ...settingsFor(b).fees,
})
/** a branch's Christmas slide: Kirkuk and Erbil, 4:00 pm to midnight, until staff change it */
export const xmasFor = (b: BranchId = state.customerBranch): XmasSet => ({ on: b === 'kirkuk' || b === 'erbil', start: '16:00', end: '00:00', ...settingsFor(b).xmas })
/** the Christmas slide's daily window for useCountdown */
export function xmasHours(b?: BranchId): [{ h: number; m: number }, { h: number; m: number }] {
  const x = xmasFor(b), a = hm(x.start), z = hm(x.end)
  return [a, z.h * 60 + z.m <= a.h * 60 + a.m ? { h: 24, m: 0 } : z]
}
/* What a barista and a supervisor may do besides the orders (owner, 2026-12-13: "add controls for manager to control
 * roles for supervisor and barista"; chosen: what each role can do, set by each branch's manager). Three rights, per
 * branch and role, kept in the branch's settings; the database reads the same settings and keeps the same limits
 * (supabase/migrations/20261213000200_role_rights.sql). A manager always has them all. */
export type StaffRole = 'barista' | 'supervisor' | 'coordinator' // coordinator (owner, 2026-12-30): starts with a supervisor's rights
export type Right = 'stock' | 'prices' | 'menu' | 'events' | 'offers' | 'website' | 'tools' | 'analytics' | 'reports' | 'logs' | 'cancel' | 'discount' | 'gift'
// in the order the Roles card lists them (owner, 2026-12-13: "add more control to what they can access")
export const RIGHTS: Right[] = ['cancel', 'discount', 'gift', 'stock', 'prices', 'menu', 'events', 'offers', 'website', 'tools', 'analytics', 'reports', 'logs']
export const STAFF_ROLES: StaffRole[] = ['coordinator', 'supervisor', 'barista']
// not set = as before the switches existed: stock, events and offers for a supervisor only; the three order actions
// for both roles (every role could); the rest for the manager alone. The database has the same defaults.
const rightDefault = (role: StaffRole, right: Right) => (right === 'stock' || right === 'events' || right === 'offers' ? role !== 'barista' : right === 'cancel' || right === 'discount' || right === 'gift')
export const roleCan = (b: BranchId, role: StaffRole, right: Right): boolean => settingsFor(b).roles?.[role]?.[right] ?? rightDefault(role, right)
export const HOME_SECS: HomeSec[] = ['events', 'shop', 'cotd', 'build']
/** Home's sections in the branch's order (one the saved order does not name goes last), and the ones switched off */
export function homeFor(b: BranchId = state.customerBranch): HomeSet {
  const h = settingsFor(b).home
  const order = (h?.order ?? []).filter((x, i, l) => HOME_SECS.includes(x) && l.indexOf(x) === i)
  return { order: [...order, ...HOME_SECS.filter((x) => !order.includes(x))], off: (h?.off ?? []).filter((x) => HOME_SECS.includes(x)) }
}
/** the list of branches changed: put it in place, and move whoever is looking at a branch that is gone or hidden */
export function setBranches(list: Branch[]) {
  if (!list.length) return
  BRANCHES.splice(0, BRANCHES.length, ...list)
  const open = BRANCHES.filter((b) => b.active)
  const patch: Partial<StaffData> = {}
  if (!open.some((b) => b.id === state.customerBranch)) patch.customerBranch = (open[0] ?? BRANCHES[0]).id
  if (!BRANCHES.some((b) => b.id === state.branch)) patch.branch = BRANCHES[0].id
  if (Object.keys(patch).length) update(() => patch)
}
/** a branch's events: its own from the database once staff have saved them (owner, 2026-11-23: an edit must reach
 *  the website, not stay in the editor's browser), else the list every device starts with */
export function eventsFor(b: BranchId = state.customerBranch): EventX[] { return state.settings[b]?.events ?? state.events } // a declaration reading `state` only: apply() runs before `settingsFor` exists
/** the dashboard's branch gets a new list of events (sent to the database with the branch's other settings) */
export const setEvents = (fn: (list: EventX[]) => EventX[]) => update((st) => ({ settings: { ...st.settings, [st.branch]: { ...settingsFor(st.branch), events: fn(eventsFor(st.branch)) } } }))
export function activeEvent(b?: BranchId): EventX | undefined { return eventsFor(b).find((e) => e.active && e.items.length) } // a declaration: apply() runs before this line
/** every event running for the branch, in the dashboard's order (owner, 2026-12-10: "allow more than 1 event") */
export function activeEvents(b?: BranchId): EventX[] { return eventsFor(b).filter((e) => e.active && e.items.length) }
/** a branch's offers: the customer's branch on the website, the dashboard's branch when it passes `data.branch` */
export function offersFor(b: BranchId = state.customerBranch): Offer[] { return state.offers[b] ?? [] } // a declaration: apply() runs before this line
export const positiveOffer = (b?: BranchId): Offer | undefined => offersFor(b).find((o) => o.id === 'positive')

/* ---- warehouse ---- */
export const costOf = (name: string, s: StaffData = state): number | null => {
  const r = s.recipes[name]
  if (!r?.length) return null
  return Math.round(r.reduce((sum, l) => sum + (s.ingredients.find((i) => i.id === l.ing)?.cost ?? 0) * l.qty, 0))
}
export const sellOf = (it: MenuItem) => (Array.isArray(it.price) ? it.price[0] : it.price)

/* ---- visits (Analytics → Traffic): one per browser session, by where the visitor came from ---- */
export function recordVisit() {
  try {
    if (sessionStorage.getItem('mars-visit')) return
    sessionStorage.setItem('mars-visit', '1')
  } catch { return }
  const ref = document.referrer
  const q = location.search
  const host = ref ? new URL(ref).hostname : ''
  const source = /igsh|utm_source=ig/i.test(q) || /instagram/i.test(host) ? 'Instagram'
    : /facebook|fb\./i.test(host) ? 'Facebook'
      : /google/i.test(host) ? 'Google'
        : !host || host === location.hostname ? 'Direct' : 'Referral'
  const d = new Date()
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` // local day, as stats.ts reads it
  update((s) => ({ visits: { ...s.visits, [day]: { ...s.visits[day], [source]: (s.visits[day]?.[source] ?? 0) + 1 } } }))
}
