/* Meta Pixel of the "Mars Official" ad account (asked for by Mars's ads manager, 2026-12-23), for KIRKUK ONLY: Erbil has an
 * ad account of its own, so nothing is sent while the customer has Erbil picked. Never on the staff dashboard.
 *
 * Events: PageView (once, when the Kirkuk site is open), ViewContent (an item is opened), AddToCart, InitiateCheckout
 * (the order screen opens) and Purchase (an order is placed, with its total). Every event carries an event ID; Purchase's
 * is the order's lasting identity (`uid`), the one a server-side Conversions API event would send too, so Meta counts the
 * two as one (deduplication). No name, phone number or address is ever sent from here.
 *
 * The server-side copy of Purchase (Meta's Conversions API) is sent by the `meta-capi` function, called from here once the
 * order is in the database; it reads the order itself, so this page tells it only which order.
 *
 * The pixel ID is public by nature (it is in every page that carries a pixel). On localhost Meta's script is not loaded:
 * the calls only queue in `window.fbq.queue`, where a test can read them. */
import { backendKey, backendOn, backendUrl } from './backend'
import { customerBranch, subscribeStaff } from './staff/store'

const PIXEL_ID = '1684785945470441'
const BRANCH = 'kirkuk'
const CURRENCY = 'IQD'

type Fbq = { (...a: unknown[]): void; queue: unknown[][]; callMethod?: (...a: unknown[]) => void; push: unknown; loaded: boolean; version: string }
declare global { interface Window { fbq?: Fbq; _fbq?: Fbq } }

const local = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
const on = () => typeof window !== 'undefined' && location.hash !== '#staff' && customerBranch() === BRANCH

let started = false
function start() {
  if (started) return
  started = true
  if (!window.fbq) {
    // Meta's own stub: calls queue until its script has loaded
    const n = function (...a: unknown[]) { if (n.callMethod) n.callMethod(...a); else n.queue.push(a) } as Fbq
    n.push = n; n.loaded = true; n.version = '2.0'; n.queue = []
    window.fbq = n
    if (!window._fbq) window._fbq = n
    if (!local()) {
      const s = document.createElement('script')
      s.async = true
      s.src = 'https://connect.facebook.net/en_US/fbevents.js'
      document.head.appendChild(s)
    }
  }
  window.fbq!('init', PIXEL_ID)
  send('PageView')
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
function send(event: string, data?: Record<string, unknown>, id: string = newId()) {
  try { window.fbq?.('track', event, data ?? {}, { eventID: id }) } catch { /* a blocked or broken pixel never breaks the site */ }
}
let last = '', lastAt = 0
function track(event: string, data?: Record<string, unknown>, id?: string) {
  if (!on()) return
  // the same event twice within a second is one event (a screen that mounts twice)
  const key = event + JSON.stringify(data ?? {}), now = Date.now()
  if (key === last && now - lastAt < 1000) return
  last = key; lastAt = now
  start()
  send(event, data, id)
}

/** Call once when the site starts: the pixel starts as soon as Kirkuk is the picked branch (now, or when it is picked). */
export function startPixel() {
  if (typeof window === 'undefined') return
  const check = () => { if (on()) start() }
  check()
  subscribeStaff(check)
}

const product = (name: string, price: number, qty = 1) => ({ content_ids: [name], content_name: name, content_type: 'product', contents: [{ id: name, quantity: qty, item_price: price }], value: price * qty, currency: CURRENCY })

/** an item's screen is opened */
export const pixelView = (name: string, price: number) => track('ViewContent', product(name, price))
/** an item is added to the basket */
export const pixelAdd = (name: string, price: number, qty: number) => track('AddToCart', product(name, price, qty))
/** the order screen is opened with a basket */
export const pixelCheckout = (lines: { name: string; price: number; qty: number }[], total: number) =>
  track('InitiateCheckout', { content_ids: lines.map((l) => l.name), content_type: 'product', contents: lines.map((l) => ({ id: l.name, quantity: l.qty, item_price: l.price })), num_items: lines.reduce((n, l) => n + l.qty, 0), value: total, currency: CURRENCY })
/** an order is placed: `id` is the order's lasting identity, the event ID a server-side event must repeat */
export const pixelPurchase = (id: string | undefined, total: number, items: number) =>
  track('Purchase', { content_type: 'product', num_items: items, value: total, currency: CURRENCY }, id)

const cookie = (name: string) => document.cookie.split('; ').find((c) => c.startsWith(name + '='))?.slice(name.length + 1)
/** The order has reached the database: ask the server to tell Meta too (the same event ID as the pixel's Purchase).
 *  `test` is a "Test events" code from Events Manager, kept in this browser by `localStorage['mars-pixel-test']`. */
export function pixelServerPurchase(uid: string | undefined, branch: string | undefined) {
  if (!uid || branch !== BRANCH || !backendOn || typeof window === 'undefined' || location.hash === '#staff') return
  let test: string | undefined
  try { test = localStorage.getItem('mars-pixel-test') || undefined } catch { /* private mode */ }
  fetch(`${backendUrl}/functions/v1/meta-capi`, {
    method: 'POST',
    keepalive: true, // still sent if the customer leaves the page
    headers: { 'content-type': 'application/json', apikey: backendKey!, authorization: `Bearer ${backendKey}` },
    body: JSON.stringify({ uid, fbp: cookie('_fbp'), fbc: cookie('_fbc'), url: location.origin + location.pathname, ...(test && { test }) }),
  }).catch(() => { /* Meta's copy is a bonus: the order itself is safe */ })
}
