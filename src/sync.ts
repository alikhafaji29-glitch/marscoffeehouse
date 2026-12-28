import { pixelServerPurchase } from './pixel'
import type { SupabaseClient } from '@supabase/supabase-js'
import { applyRemoteStatus, dropClerk, importOrders, markGone, markHeld, markRefused, markSynced, myOrders, retagClerk, setOrderPlacedHook } from './account'
import type { Discount, Dispatch, Order, ReplenishReason } from './account'
import { backendOn, clerkOldId, clerkUserId, ensureUser, getClerkClient, getClient } from './backend'
import { isActive, recentlyCancelled } from './orders'
import type { Status } from './orders'

/*
 * The customer's side of the shared backend: an order placed on this device is also written to the database (so the
 * staff dashboard on another device sees it), and the stages staff move it through come back to this device's tracker.
 * The device's own copy stays the thing the screens read: with no connection the order is still placed and shown here,
 * and it is sent as soon as the page can reach the server again.
 */
export interface OrderRow {
  uid: string; code: string; created_at: string; branch: string; status: Status; history: { stage: Status; at: number }[]; cancel_reason: string | null
  total: number; items: string[]; pay: 'wallet' | 'pickup'; fulfil: 'pickup' | 'delivery'
  customer_name: string | null; customer_phone: string | null; delivery_phone: string | null; address: string | null
  location: { lat: number; lng: number; acc?: number } | null; gift_to: string | null
  offer: NonNullable<Order['offer']> | null; points: number; note: string | null; arrive_at: string | null
  location_from?: string | null
  lang?: 'en' | 'ar' | 'ku' | null
  wa?: { asked_at?: string; replies?: { kind: string; text?: string; lat?: number; lng?: number; at: string }[] } | null
  discount?: Discount | null
  courier?: string | null
  dispatch?: Dispatch | null
  area?: string | null
  area_fee?: number | null
  free_delivery?: boolean | null
  delivery_fee_due?: boolean | null
  service_fee?: number | null
  line_prices?: Record<string, number> | null
  replenish?: { of_uid?: string; of_code: string; reason: ReplenishReason; note?: string | null } | null
}
/** the site's language on this device (i18n keeps it here) */
const siteLang = (): 'en' | 'ar' | 'ku' => {
  try { const l = localStorage.getItem('mars-lang'); return l === 'ar' || l === 'ku' ? l : 'en' } catch { return 'en' }
}
export const toRow = (o: Order) => ({
  uid: o.uid!, code: o.id, branch: o.branch ?? 'erbil', total: o.total, items: o.items, pay: o.pay ?? 'pickup', fulfil: o.fulfil ?? 'pickup',
  customer_name: o.customer?.name?.slice(0, 80) ?? null, customer_phone: o.customer?.phone ?? null,
  delivery_phone: o.delivery?.phone ?? null, address: o.delivery?.address?.slice(0, 400) ?? null, location: o.delivery?.location ?? null,
  gift_to: o.giftTo ?? null, offer: o.offer ?? null, points: o.points, note: o.note ?? null,
  arrive_at: o.arriveAt ? new Date(o.arriveAt).toISOString() : null,
  lang: o.lang ?? siteLang(),
  ...(o.freeDelivery && { free_delivery: true }),
  ...(o.deliveryFeeDue && { delivery_fee_due: true }),
  ...(o.serviceFee && { service_fee: o.serviceFee }),
  ...(o.linePrices && { line_prices: o.linePrices }),
  ...(o.delivery?.area && { area: o.delivery.area.slice(0, 80) }),
  ...(o.delivery?.fee && { area_fee: o.delivery.fee }),
})
export const fromRow = (r: OrderRow): Order => ({
  id: r.code, uid: r.uid, synced: true, at: Date.parse(r.created_at), total: r.total, items: r.items, points: r.points, pay: r.pay,
  status: r.status, history: r.history ?? [], cancelReason: r.cancel_reason ?? undefined,
  customer: r.customer_name || r.customer_phone ? { name: r.customer_name ?? '', phone: r.customer_phone ?? '' } : undefined,
  fulfil: r.fulfil,
  delivery: r.fulfil === 'delivery' ? { phone: r.delivery_phone ?? r.customer_phone ?? '', address: r.address ?? '', location: r.location ?? undefined, ...(r.area && { area: r.area }), ...(r.area_fee && { fee: r.area_fee }) } : undefined,
  giftTo: r.gift_to ?? undefined, branch: r.branch, offer: r.offer ?? undefined, note: r.note ?? undefined,
  arriveAt: r.arrive_at ? Date.parse(r.arrive_at) : undefined,
  ...(r.location_from && { locationFrom: r.location_from }),
  ...(r.lang && { lang: r.lang }),
  ...(r.courier && { courier: r.courier }),
  ...((r.dispatch?.by === 'sufyan' || r.dispatch?.by === 'biz') && { dispatch: r.dispatch }),
  ...(r.free_delivery && { freeDelivery: true }),
  ...(r.delivery_fee_due && { deliveryFeeDue: true }),
  ...(r.service_fee && { serviceFee: r.service_fee }),
  ...(r.line_prices && { linePrices: r.line_prices }),
  ...(r.discount && { discount: { kind: r.discount.kind, value: r.discount.value, amount: r.discount.amount, before: r.discount.before } }),
  ...(r.replenish && { replenish: { ofUid: r.replenish.of_uid, ofCode: r.replenish.of_code, reason: r.replenish.reason, ...(r.replenish.note && { note: r.replenish.note }) } }),
  ...(r.wa?.asked_at && { wa: { askedAt: Date.parse(r.wa.asked_at), replies: (r.wa.replies ?? []).map((x) => ({ ...x, at: Date.parse(x.at) })) } }),
})

let listening = false
let timer = 0

async function push(sb: SupabaseClient, o: Order) {
  const { error } = await sb.from('orders').insert(toRow(o))
  // 23505: this order is already there (sent, but the page closed before it heard back)
  if (!error || error.code === '23505') markSynced(o.uid!)
  if (!error) pixelServerPurchase(o.uid, o.branch) // Kirkuk only: Meta's server-side copy of the purchase (src/pixel.ts)
  else if (o.clerk && /jwt|token|auth|PGRST30/i.test(`${error.code} ${error.message}`)) {
    // a Clerk order the database will not take with Clerk's session (Supabase → Third-party auth → Clerk not set up,
    // or the session expired): never leave it stuck, it goes as this device's own order, as before Clerk
    dropClerk(o.uid!)
    console.warn('[backend] Clerk session not accepted, order sent as a guest order:', error.message)
  } else {
    // P0001: the database's limit of 10 orders an hour from one device; the customer is told, and it is tried again
    // P0010: the branch paused orders (Tools) before this page heard: shown as cancelled, not tried again
    // 23514 / 22001 / 22P02 / 23502: the order itself breaks one of the database's limits, so no retry can send it
    // (2026-12-23): the customer is told it did not go through, in place of "sending" for ever
    if (error.code === 'P0010') markRefused(o.uid!)
    else if (['23514', '22001', '22P02', '23502'].includes(error.code)) markRefused(o.uid!, 'notsent')
    else if (error.code === 'P0001') markHeld(o.uid!, 'limit')
    console.warn('[backend] order not sent yet:', error.message)
  }
}

/* An order this device could not send is never sent late (Erbil, 2026-12-25: two orders that had stayed on a phone for
 * days went out the moment the site was opened again, and the branch made four combos nobody was waiting for). Past
 * 15 minutes it is not sent: if the database has it after all (sent, but the page closed before it heard back) it is
 * followed as usual; if not, the customer is told it did not go through and can order again. */
const STALE_MS = 15 * 60 * 1000
async function send(sb: SupabaseClient, o: Order) {
  if (Date.now() - o.at <= STALE_MS) return push(sb, o)
  const { data, error } = await sb.from('orders').select('uid').eq('uid', o.uid!).limit(1)
  if (error) { console.warn('[backend] could not check an old unsent order:', error.message); return } // asked again on the next check
  if (data?.length) markSynced(o.uid!)
  else markRefused(o.uid!, 'notsent')
}

/** the stages of this device's orders, as the database has them now */
async function pull(sb: SupabaseClient, clerkId: string | null) {
  // the ones on their way, and a recent cancellation whose reason this device has not heard yet; each read by the
  // identity it belongs to (a Clerk order by that Clerk session, the others by this device's Supabase identity)
  const uids = myOrders().filter((o) => o.uid && o.synced && (o.clerk ?? null) === clerkId && (isActive(o) || (recentlyCancelled(o) && !o.cancelReason))).map((o) => o.uid!)
  if (!uids.length) return
  const { data, error } = await sb.from('orders').select('uid,code,status,history,cancel_reason,items,total,offer,note').in('uid', uids)
  if (error) { console.warn('[backend] could not read order stages:', error.message); return }
  const rows = data as Pick<OrderRow, 'uid' | 'code' | 'status' | 'history' | 'cancel_reason' | 'items' | 'total' | 'offer' | 'note'>[]
  for (const r of rows) applyRemoteStatus(r.uid, r.status, r.history, r.cancel_reason, r)
  // an order the database no longer has was deleted there (owner, 2026-10-22: test orders cleared but still tracked on
  // the phone): stop following it. (The read is as this device's identity, the one that placed it; staff signed in on
  // the same browser read their branch's orders, so only another branch's would be missed there.)
  const found = new Set(rows.map((r) => r.uid))
  for (const uid of uids) if (!found.has(uid)) markGone(uid)
}

/** a customer signed in with Clerk: the account's last 20 orders, from any device and any day, come to this one (owner,
 *  2026-11-06: signed in after the move to Clerk production, past orders "missing"; it was the last day only) */
async function bringClerkOrders(sb: SupabaseClient, clerkId: string) {
  const { data, error } = await sb.from('orders').select('*').eq('clerk_id', clerkId).order('created_at', { ascending: false }).limit(20)
  if (error) { console.warn('[backend] could not read the account\'s orders:', error.message); return }
  importOrders((data as OrderRow[]).map((r) => ({ ...fromRow(r), clerk: clerkId })))
}

let clerkSeen: string | null = null
let clerkListening = false
async function run() {
  const clerkId = clerkUserId()
  // an account copied from Clerk development: this device's orders under its old id are its own (decision 251)
  const oldId = clerkOldId()
  if (clerkId && oldId && oldId !== clerkId) retagClerk(oldId, clerkId)
  const mine = myOrders().filter((o) => o.uid)
  // the Clerk account's own orders, through a client signed with its session
  if (clerkId) {
    const cb = await getClerkClient()
    if (cb) {
      if (clerkSeen !== clerkId) { clerkSeen = clerkId; await bringClerkOrders(cb, clerkId) }
      for (const o of mine.filter((x) => !x.synced && x.clerk === clerkId)) await send(cb, o)
      await pull(cb, clerkId)
      if (!clerkListening) {
        clerkListening = true
        cb.channel('my-clerk-orders')
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders' }, (p) => {
            const r = p.new as OrderRow
            applyRemoteStatus(r.uid, r.status, r.history, r.cancel_reason, r)
          })
          .subscribe()
      }
    }
  }
  // the rest: this device's Supabase identity (guests), as before. A Clerk order waits for its account to sign in again
  const own = mine.filter((o) => !o.clerk)
  const waiting = own.filter((o) => !o.synced)
  const active = own.filter((o) => o.synced && (isActive(o) || (recentlyCancelled(o) && !o.cancelReason)))
  if (!waiting.length && !active.length) { startTimer(); return }
  const sb = await getClient()
  if (!sb || !(await ensureUser(sb))) { startTimer(); return } // tried again in 20 seconds (2026-12-23: it was not, and the order stayed on "sending")
  for (const o of waiting) await send(sb, o)
  await pull(sb, null)
  if (!listening) {
    listening = true
    // the row rules let a customer hear only their own orders
    sb.channel('my-orders')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders' }, (p) => {
        const r = p.new as OrderRow
        applyRemoteStatus(r.uid, r.status, r.history, r.cancel_reason, r)
      })
      .subscribe()
  }
  startTimer()
}
// a slow check behind the live channels, while something is still on its way (and to notice a Clerk sign-in)
function startTimer() { if (!timer) timer = window.setInterval(() => { if (!document.hidden) void run() }, 20000) }

/** called once at start-up (main.tsx) */
export function startSync() {
  if (!backendOn) return
  setOrderPlacedHook(() => void run())
  void run()
  // Clerk loads after the page: once it knows the customer, their orders follow
  const waitClerk = window.setInterval(() => { const c = (globalThis as { Clerk?: { loaded?: boolean } }).Clerk; if (c?.loaded) { window.clearInterval(waitClerk); void run() } }, 500)
  window.setTimeout(() => window.clearInterval(waitClerk), 15000)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void run() })
  window.addEventListener('online', () => void run())
}
