import { useSyncExternalStore } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { localPreviousPins, replenishLocal, setOrderCourierLocal, setOrderDiscountLocal, setOrderPinLocal, setOrderStatus } from '../account'
import type { GeoPoint, Order, ReplenishReason } from '../account'
import { backendOn, getClient } from '../backend'
import { PRE_AHEAD, countAt } from '../orders'
import type { Stage } from '../orders'
import { fromRow } from '../sync'
import { readStaffConfig, seedConfig } from './store'
import type { Feedback } from '../feedback'
import type { SurveyAnswer } from '../survey'
import type { OrderRow } from '../sync'
import type { Customer } from './smart'

/*
 * The staff dashboard's side of the shared backend. With the backend on, staff sign in with an email and password
 * (a sign-in the owner listed in the `staff` table for a branch), the Orders page reads every order of that branch
 * from the database and hears new ones live, and a stage change is written there so the customer's phone follows.
 * Without the backend the dashboard keeps its PIN and this browser's own orders.
 */
export interface Remote {
  ready: boolean // the first check of who is signed in has finished
  staff: { branch: string | null; name: string; email: string; role: 'barista' | 'manager' | 'supervisor' | 'coordinator' } | null // barista: the orders only (owner, 2026-10-22); supervisor: orders, stock, events and offers (owner, 2026-12-13)
  orders: Order[]
  feedback: Feedback[] // the branch's customer feedback, newest first (owner, 2026-10-22)
  survey: SurveyAnswer[] // the lentil soup survey's answers, newest first (owner, 2026-12-10)
  error: '' | 'load' | 'move'
}
let state: Remote = { ready: !backendOn, staff: null, orders: [], feedback: [], survey: [], error: '' }
const listeners = new Set<() => void>()
const set = (patch: Partial<Remote>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()) }
export function useRemote(): Remote {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn) }, () => state)
}

const upsert = (o: Order) => set({ orders: [o, ...state.orders.filter((x) => x.uid !== o.uid)].sort((a, b) => b.at - a.at) })
/** older orders read on demand join the list (the live ones already there win: they may be newer) */
const addOlder = (rows: OrderRow[]) => {
  const have = new Set(state.orders.map((o) => o.uid))
  const fresh = rows.map(fromRow).filter((o) => o.uid && !have.has(o.uid))
  if (fresh.length) set({ orders: [...state.orders, ...fresh].sort((a, b) => b.at - a.at) })
}
/* The dashboard keeps only the latest 300 orders (both branches: about 2–3 days), so a date before that, or a search
 * over all dates, found nothing (owner, 2026-11-10: "when they search for orders from 3, 2, 1 of nov, there is no
 * result"; HANDOFF decision 255). A picked day is read from the database (placed that day, or scheduled for it), once
 * per day; an all-dates search asks the database too. The rules still show staff their own branch only. */
const daysRead = new Set<string>()
export async function readDay(day: string): Promise<void> {
  if (!backendOn || !/^\d{4}-\d{2}-\d{2}$/.test(day) || daysRead.has(day)) return
  const sb = await getClient()
  if (!sb) return
  const [y, m, d] = day.split('-').map(Number)
  const from = new Date(y, m - 1, d).toISOString()
  const to = new Date(y, m - 1, d + 1).toISOString()
  const { data, error } = await sb.from('orders').select('*')
    // a pre-order's time is in its offer, in milliseconds (13 digits, so comparing as text is comparing as numbers)
    .or(`and(created_at.gte.${from},created_at.lt.${to}),and(arrive_at.gte.${from},arrive_at.lt.${to}),and(offer->>wantAt.gte.${Date.parse(from)},offer->>wantAt.lt.${Date.parse(to)})`)
    .order('created_at', { ascending: false }).limit(1000)
  if (error) { console.warn('[backend] could not read that day:', error.message); return }
  daysRead.add(day)
  addOlder(data as OrderRow[])
}
/** a search over all dates: the database's orders whose number, customer, phone, address or note has the text */
export async function searchOrders(text: string): Promise<void> {
  const q = text.trim().replace(/[%_,()*\\]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!backendOn || q.length < 3) return
  const sb = await getClient()
  if (!sb) return
  const digits = q.replace(/\D/g, '').replace(/^(00964|964|0)/, '')
  const like = `%${q}%`
  const ors = ['code', 'customer_name', 'address', 'note', 'cancel_reason'].map((c) => `${c}.ilike.${like}`)
  if (digits.length >= 4) ors.push(`customer_phone.ilike.%${digits}%`, `delivery_phone.ilike.%${digits}%`)
  const { data, error } = await sb.from('orders').select('*').or(ors.join(',')).order('created_at', { ascending: false }).limit(200)
  if (error) { console.warn('[backend] search not read:', error.message); return }
  addOlder(data as OrderRow[])
}
let channel: ReturnType<SupabaseClient['channel']> | null = null

async function load(sb: SupabaseClient) {
  const { data, error } = await sb.from('orders').select('*').order('created_at', { ascending: false }).limit(300)
  if (error) { console.warn('[backend] could not load orders:', error.message); set({ error: 'load' }); return }
  // the latest 300, and under them what an older day or a search had brought in (2026-12-23: coming back to the tab
  // dropped a picked older day, which then showed no orders until a reload)
  const latest = (data as OrderRow[]).map(fromRow)
  const have = new Set(latest.map((o) => o.uid))
  const oldest = latest.length ? latest[latest.length - 1].at : 0
  const older = latest.length >= 300 ? state.orders.filter((o) => o.uid && !have.has(o.uid) && o.at < oldest) : []
  set({ orders: [...latest, ...older], error: '' })
  // the customers' feedback with the order's number and customer (the rules show staff their branch's only)
  const fb = await sb.from('order_feedback').select('order_uid,branch,kind,rating,tags,comment,created_at,orders(code,customer_name,customer_phone,delivery_phone)').order('created_at', { ascending: false }).limit(60)
  if (!fb.error) {
    type Row = { order_uid: string; branch: string; kind: Feedback['kind']; rating: number | null; tags: string[]; comment: string | null; created_at: string; orders: { code: string; customer_name: string | null; customer_phone: string | null; delivery_phone: string | null } | null }
    set({ feedback: (fb.data as unknown as Row[]).map((r) => ({ order: r.order_uid, code: r.orders?.code ?? '', branch: r.branch, kind: r.kind, rating: r.rating ?? undefined, tags: r.tags ?? [], comment: r.comment ?? undefined, at: Date.parse(r.created_at), name: r.orders?.customer_name || undefined, phone: r.orders?.delivery_phone || r.orders?.customer_phone || undefined })) })
  }
}

/** the survey's answers (the rules show staff their branch's only) */
async function loadSurvey(sb: SupabaseClient) {
  const { data, error } = await sb.from('survey_answers').select('order_uid,branch,try,score,morning,tags,comment,created_at').eq('survey', 'lentil-soup').order('created_at', { ascending: false }).limit(1000)
  if (error) return
  type Row = { order_uid: string; branch: string; try: SurveyAnswer['try']; score: number | null; morning: SurveyAnswer['morning'] | null; tags: string[]; comment: string | null; created_at: string }
  set({ survey: (data as Row[]).map((r) => ({ order: r.order_uid, branch: r.branch, try: r.try, score: r.score ?? undefined, morning: r.morning ?? undefined, tags: r.tags ?? [], comment: r.comment ?? undefined, at: Date.parse(r.created_at) })) })
}

/** who is signed in, and are they staff? then the orders and the live channel */
async function enter(sb: SupabaseClient): Promise<'ok' | 'notstaff' | 'error'> {
  const { data: u } = await sb.auth.getUser()
  const user = u.user
  if (!user || user.is_anonymous) { set({ ready: true, staff: null }); return 'notstaff' }
  const { data, error } = await sb.from('staff').select('branch,name,role').eq('user_id', user.id).maybeSingle()
  if (error) { console.warn('[backend] could not check staff:', error.message); set({ ready: true, staff: null }); return 'error' }
  if (!data) { set({ ready: true, staff: null }); return 'notstaff' }
  const role = data.role === 'barista' ? 'barista' : data.role === 'supervisor' ? 'supervisor' : data.role === 'coordinator' ? 'coordinator' : 'manager' // coordinator: owner, 2026-12-30
  set({ ready: true, staff: { branch: data.branch, name: data.name ?? '', email: user.email ?? '', role } })
  await readStaffConfig() // the whole settings rows: the delivery companies and each role's rights
  if (role === 'manager') void seedConfig(data.branch) // the first manager sign-in puts this device's branch settings and offers in the database
  await load(sb)
  void loadSurvey(sb)
  channel?.unsubscribe()
  channel = sb.channel('staff-orders')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, (p) => { if (p.new && 'uid' in p.new) upsert(fromRow(p.new as OrderRow)) })
    .subscribe()
  return 'ok'
}

const wake = () => void getClient().then(async (sb) => { if (sb) await enter(sb); else set({ ready: true }) })
if (backendOn && typeof window !== 'undefined' && location.hash === '#staff') wake()
let waking = typeof window !== 'undefined' && location.hash === '#staff'
/** the dashboard was opened later in the visit (the hash changed to #staff) */
export function wakeRemote() {
  if (!backendOn || state.ready || waking) return
  waking = true
  wake()
}
// back on the tab after a while: anything the live channel missed
if (backendOn && typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.staff) void getClient().then((sb) => sb && load(sb)) })
}

/** a sign-in name without @ is a username: "demo" signs in as demo@marscoffeehouse.com (owner, 2026-10-19) */
const STAFF_DOMAIN = 'marscoffeehouse.com'
export const staffEmailOf = (name: string) => { const n = name.trim().toLowerCase(); return n.includes('@') ? n : `${n}@${STAFF_DOMAIN}` }
export async function staffSignIn(email: string, password: string): Promise<'ok' | 'bad' | 'notstaff' | 'error'> {
  const sb = await getClient()
  if (!sb) return 'error'
  const { error } = await sb.auth.signInWithPassword({ email: staffEmailOf(email), password })
  if (error) return error.status === 400 ? 'bad' : 'error'
  const res = await enter(sb)
  if (res === 'notstaff') await sb.auth.signOut() // a real sign-in, but not one the owner listed as staff
  return res
}
export async function staffSignOut() {
  channel?.unsubscribe()
  channel = null
  set({ staff: null, orders: [], feedback: [], survey: [] })
  daysRead.clear() // the next sign-in reads a picked day again
  const sb = await getClient()
  await sb?.auth.signOut()
}

/** move an order to a stage: in the database when it lives there (the customer's phone follows), else on this device */
/** cancel an order, with the reason the customer will read (owner, 2026-10-19) */
export function cancelOrder(o: Order, reason: string) {
  if (!backendOn || !state.staff || !o.uid) { setOrderStatus(o.id, 'cancelled', reason); return }
  if (o.status === 'cancelled') return
  const before = state.orders
  upsert({ ...o, status: 'cancelled', cancelReason: reason, history: [...(o.history ?? []), { stage: 'cancelled', at: Date.now() }] })
  void getClient().then(async (sb) => {
    if (!sb) return
    const { error } = await sb.from('orders').update({ status: 'cancelled', cancel_reason: reason }).eq('uid', o.uid!)
    if (error) { console.warn('[backend] could not cancel the order:', error.message); set({ orders: before, error: 'move' }) }
    else {
      if (state.error === 'move') set({ error: '' })
      if (atSufyan(o)) void sufyan(o, 'cancel') // the captain is called off too (refused by Sufyan once he has picked it up)
      if (atBiz(o)) void biz(o, 'cancel') // Erbil: the same at Biz
    }
  })
}
export function moveOrder(o: Order, stage: Stage) {
  if (!backendOn || !state.staff || !o.uid) { setOrderStatus(o.id, stage); return }
  // the order as it is now, not as the caller last saw it: the routes window keeps the orders it opened with, and one
  // cancelled or merged meanwhile must not come back to life (2026-12-23)
  const now = state.orders.find((x) => x.uid === o.uid)
  if (now) o = now
  if (o.status === stage || o.status === 'cancelled') return
  const before = state.orders
  upsert({ ...o, status: stage, history: [...(o.history ?? []), { stage, at: Date.now() }] }) // at once on screen; the live channel confirms
  void getClient().then(async (sb) => {
    if (!sb) return
    const { error } = await sb.from('orders').update({ status: stage }).eq('uid', o.uid!).neq('status', 'cancelled')
    if (error) { console.warn('[backend] could not move the order:', error.message); set({ orders: before, error: 'move' }) }
    else {
      if (state.error === 'move') set({ error: '' })
      // Kirkuk: an accepted delivery order goes to Sufyan Delivery, which calls a captain (owner, 2026-12-25)
      if (stage === 'preparing' && o.branch === SUFYAN_BRANCH && o.fulfil === 'delivery' && !o.giftTo && !atSufyan(o)) void sufyan(o, 'send')
    }
  })
}

/* Sufyan Delivery ("Al-Hut"), the company that delivers the Kirkuk branch's website orders (owner, 2026-12-25;
 * supabase/functions/sufyan). The order's state there comes back on the order itself (`dispatch`), live. */
export const SUFYAN_BRANCH = 'kirkuk'
/** Sufyan really has this order (a test send does not count) and it is still on its way there */
export const atSufyan = (o: Order) => o.dispatch?.by === 'sufyan' && !!o.dispatch.id && !o.dispatch.test && o.dispatch.status !== 'cancelled' && o.dispatch.status !== 'delivered'
/* Biz, the company that delivers the Erbil branch's website orders (owner, 2026-12-28; supabase/functions/biz).
 * Staff send an order from its card; Biz's office approves it, then finds a driver. Biz sends no notifications, so
 * the card asks for the state while the order is there. Every order sent is a real one: Biz has no test mode. */
export const BIZ_BRANCH = 'erbil'
/** Biz has this order and it is still on its way there */
export const atBiz = (o: Order) => o.dispatch?.by === 'biz' && !!o.dispatch.id && !['delivered', 'cancelled', 'not_delivered'].includes(o.dispatch.status ?? '')
export async function biz(o: Order, action: 'send' | 'cancel' | 'status'): Promise<SufyanResult> {
  const sb = backendOn && o.uid ? await getClient() : null
  if (!sb) return { ok: false, reason: 'no_backend' }
  const { data, error } = await sb.functions.invoke('biz', { body: { order_uid: o.uid, action } })
  if (error) return { ok: false, reason: 'unreachable', message: error.message }
  const r = data as SufyanResult & { dispatch?: Order['dispatch'] }
  const now = state.orders.find((x) => x.uid === o.uid)
  if (now && r.dispatch) upsert({ ...now, dispatch: r.dispatch })
  return r
}
/* Staff accounts (owner, 2026-12-30; supabase/functions/staff-admin): a manager lists a branch's staff and adds a
 * login. The password typed in the form goes to the server once and is kept nowhere here. */
export type StaffAccount = { id?: string; name: string; email: string; role: 'barista' | 'supervisor' | 'coordinator' | 'manager'; me?: boolean }
export type StaffAdminResult = { ok: boolean; reason?: string; staff?: StaffAccount[] | StaffAccount }
export async function staffAdmin(body: { action: 'list'; branch: string | null } | { action: 'remove'; branch: string | null; id: string } | { action: 'add'; branch: string | null; name: string; email: string; password: string; role: StaffAccount['role'] }): Promise<StaffAdminResult> {
  const sb = backendOn ? await getClient() : null
  if (!sb) return { ok: false, reason: 'no_backend' }
  const { data, error } = await sb.functions.invoke('staff-admin', { body })
  if (error) return { ok: false, reason: 'unreachable' }
  return data as StaffAdminResult
}
export type SufyanResult = { ok: boolean; reason?: string; message?: string; test?: boolean }
export async function sufyan(o: Order, action: 'send' | 'cancel' | 'status'): Promise<SufyanResult> {
  const sb = backendOn && o.uid ? await getClient() : null
  if (!sb) return { ok: false, reason: 'no_backend' }
  const { data, error } = await sb.functions.invoke('sufyan', { body: { order_uid: o.uid, action } })
  if (error) return { ok: false, reason: 'unreachable', message: error.message }
  const r = data as SufyanResult & { dispatch?: Order['dispatch'] }
  // on screen at once; the live channel confirms
  const now = state.orders.find((x) => x.uid === o.uid)
  if (now && r.dispatch) upsert({ ...now, dispatch: r.dispatch })
  return r
}

/** send a delivery order to a driver through the WhatsApp Cloud API (supabase/functions/send-whatsapp). `ok: false`
 *  with a reason when it cannot: no backend, the function not there yet ('unreachable'), not set up ('not_configured'),
 *  or Meta refused ('meta', with Meta's message); the caller then opens WhatsApp instead */
export type WaResult = { ok: boolean; reason?: string; message?: string }
/** the delivery company that took an order (order_set_courier; 2026-10-28); '' = none */
export function setCourier(o: Order, courier: string) {
  if ((o.courier ?? '') === courier) return
  if (!backendOn || !o.uid) { setOrderCourierLocal(o.id, courier); return }
  upsert({ ...o, courier: courier || undefined }) // at once; the live channel confirms
  void getClient().then(async (sb) => {
    if (!sb) return
    const { error } = await sb.rpc('order_set_courier', { p_uid: o.uid, p_courier: courier })
    if (error) console.warn('[backend] delivery company not saved:', error.message)
  })
}
/** the delivery fee of an order's area, changed by staff on the card (1,000 / 2,000 / 3,000; 0 = not set); Kirkuk, 2026-12-25 */
export function setAreaFee(o: Order, fee: number) {
  if (!o.delivery || (o.delivery.fee ?? 0) === fee) return
  const next: Order = { ...o, delivery: { ...o.delivery, fee: fee || undefined } }
  if (!backendOn || !o.uid) return
  upsert(next) // at once; the live channel confirms
  void getClient().then(async (sb) => {
    if (!sb) return
    const { error } = await sb.from('orders').update({ area_fee: fee || null }).eq('uid', o.uid!)
    if (error) { console.warn('[backend] delivery fee not saved:', error.message); upsert(o) }
  })
}
/** delivered delivery orders of a branch placed between two times, for the Deliveries report (2026-10-28): straight from
 *  the database, since the dashboard itself keeps only the latest orders; null = could not read */
export async function deliveredOrders(branch: string, from: number, to: number): Promise<Order[] | null> {
  const sb = await getClient()
  if (!sb) return null
  const { data, error } = await sb.from('orders').select('*').eq('branch', branch).eq('fulfil', 'delivery').in('status', ['delivered', 'onway'])
    .gte('created_at', new Date(from - PRE_AHEAD).toISOString()).lt('created_at', new Date(to).toISOString()).order('created_at').limit(3000)
  if (error) { console.warn('[backend] deliveries not read:', error.message); return null }
  // a pre-order belongs to the day it is for, not the day it was placed (2026-11-23)
  return (data as OrderRow[]).map(fromRow).filter((o) => countAt(o) >= from && countAt(o) < to).sort((a, b) => countAt(a) - countAt(b))
}
/** Smart report: one row per customer of a branch (null = every branch, the owner only), counted for a period by the
 *  database (`customer_report`, managers only); null = could not read */
export async function customerReport(branch: string | null, from: number, to: number, items: string[], catItems: string[]): Promise<Customer[] | null> {
  const sb = await getClient()
  if (!sb) return null
  type Row = { phone: string; name: string; branch: string; orders: number; spent: number; cancelled: number; delivery: number; pickup: number; offers: number; morning: number; afternoon: number; evening: number; item_orders: number; cat_orders: number; fav: string; ever: number; first_at: string | null; last_at: string | null; dow: number[] | null; couriers: string[] | null; discounts: number | null; gifts: number | null }
  const out: Customer[] = []
  for (let page = 0; page < 60; page++) {
    const { data, error } = await sb.rpc('customer_report', { p_branch: branch, p_from: new Date(Math.max(0, from)).toISOString(), p_to: new Date(to).toISOString(), p_items: items, p_cat_items: catItems }).order('phone').range(page * 1000, page * 1000 + 999)
    if (error) { console.warn('[backend] smart report not read:', error.message); return null }
    for (const r of (data ?? []) as Row[]) out.push({ phone: r.phone, name: r.name, branch: r.branch, orders: r.orders, spent: Number(r.spent), cancelled: r.cancelled, delivery: r.delivery, pickup: r.pickup, offers: r.offers, morning: r.morning, afternoon: r.afternoon, evening: r.evening, itemOrders: r.item_orders, catOrders: r.cat_orders, fav: r.fav, dow: r.dow ?? [0, 0, 0, 0, 0, 0, 0], couriers: r.couriers ?? [], discounts: r.discounts ?? 0, gifts: r.gifts ?? 0, ever: r.ever, firstAt: r.first_at ? Date.parse(r.first_at) : undefined, lastAt: r.last_at ? Date.parse(r.last_at) : undefined })
    if ((data ?? []).length < 1000) break
  }
  return out
}
/** every order of one customer, by the last 10 digits of their phone (the Customers page's items window, 2026-12-13);
 *  a branch, or null for every branch the caller may read; null = could not read */
export async function customerOrders(branch: string | null, phone: string): Promise<Order[] | null> {
  const sb = await getClient()
  const tail = phone.replace(/\D/g, '').slice(-10)
  if (!sb || tail.length !== 10) return null
  let q = sb.from('orders').select('*').or(`customer_phone.ilike.%${tail},delivery_phone.ilike.%${tail}`).order('created_at', { ascending: false }).limit(1000)
  if (branch) q = q.eq('branch', branch)
  const { data, error } = await q
  if (error) { console.warn('[backend] customer orders not read:', error.message); return null }
  return (data as OrderRow[]).map(fromRow)
}
/** every order of a branch placed between two times, for Analytics (2026-11-23): the dashboard itself keeps only the
 *  latest 300, so a week or a month was counted short; null = could not read */
export async function ordersInRange(branch: string, from: number, to: number): Promise<Order[] | null> {
  const sb = await getClient()
  if (!sb) return null
  const out: Order[] = []
  for (let page = 0; page < 40; page++) {
    const { data, error } = await sb.from('orders').select('*').eq('branch', branch)
      .gte('created_at', new Date(from).toISOString()).lt('created_at', new Date(to).toISOString()).order('created_at').range(page * 1000, page * 1000 + 999)
    if (error) { console.warn('[backend] analytics orders not read:', error.message); return null }
    out.push(...(data as OrderRow[]).map(fromRow))
    if ((data ?? []).length < 1000) break
  }
  return out
}
/** a discount on an active order (order_set_discount; 2026-10-28): '' when saved, else why not */
export async function setDiscount(o: Order, kind: 'pct' | 'fixed' | 'none', value = 0): Promise<string> {
  if (!backendOn || !o.uid) return setOrderDiscountLocal(o.id, kind, value) ? '' : 'invalid'
  const sb = await getClient()
  if (!sb) return 'offline'
  const { data, error } = await sb.rpc('order_set_discount', { p_uid: o.uid, p_kind: kind, p_value: value })
  if (error) return error.message
  const before = o.discount?.before ?? o.total
  upsert({ ...o, total: data as number, discount: kind === 'none' ? undefined : { kind, value, amount: before - (data as number), before } }) // at once; the live channel confirms
  return ''
}
/** a free replenishment for this order's customer (order_replenish; 2026-10-28): the new order's code, or why not */
export async function replenishOrder(o: Order, items: string[], reason: ReplenishReason, note: string): Promise<{ code?: string; error?: string }> {
  if (!backendOn || !o.uid) return { code: replenishLocal(o, items, reason, note.trim() || undefined) }
  const sb = await getClient()
  if (!sb) return { error: 'offline' }
  const { data, error } = await sb.rpc('order_replenish', { p_uid: o.uid, p_items: items, p_reason: reason, p_note: note.trim() || null })
  if (error) return { error: error.message }
  return { code: data as string } // the new order arrives through the live channel
}
/** "Ask for location": the approved template to the customer's own number, in the language staff chose */
export async function askLocation(o: Order, lang: 'en' | 'ar' | 'ku'): Promise<WaResult> {
  const sb = backendOn && o.uid ? await getClient() : null
  if (!sb) return { ok: false, reason: 'no_backend' }
  const { data, error } = await sb.functions.invoke('send-whatsapp', { body: { order_uid: o.uid, kind: 'location_request', lang } })
  if (error) return { ok: false, reason: 'unreachable', message: error.message }
  const r = (data as WaResult) ?? { ok: false, reason: 'unreachable' }
  if (r.ok) upsert({ ...o, wa: { ...o.wa, askedAt: Date.now() } }) // at once on screen; the live channel confirms
  return r
}
export async function sendWhatsApp(orderUid: string, to: string, text: string, lang: string, driver = '', links?: string): Promise<WaResult> {
  const sb = backendOn ? await getClient() : null
  if (!sb) return { ok: false, reason: 'no_backend' }
  const { data, error } = await sb.functions.invoke('send-whatsapp', { body: { order_uid: orderUid, to, text, lang, driver, ...(links && { links }) } })
  if (error) return { ok: false, reason: 'unreachable', message: error.message }
  return (data as WaResult) ?? { ok: false, reason: 'unreachable' }
}

/** the kept copies of the customers reports sent to the owner (private bucket `reports`, customers/sent/; 2026-12-23):
 * the file names of one branch, newest first. The database gives a manager only their branch's. */
export async function crmCopies(branch: string): Promise<{ name: string; kind: 'daily' | 'weekly' | 'evening'; day: string }[] | null> {
  const sb = backendOn ? await getClient() : null
  if (!sb) return null
  const { data, error } = await sb.storage.from('reports').list('customers/sent', { limit: 400, sortBy: { column: 'name', order: 'desc' } })
  if (error || !data) return null
  const out: { name: string; kind: 'daily' | 'weekly' | 'evening'; day: string }[] = []
  for (const f of data) {
    const m = /^Mars (daily|weekly|evening) customers report (\w+) (\d{4}-\d{2}-\d{2})\.pdf$/.exec(f.name)
    if (m && m[2].toLowerCase() === branch) out.push({ name: f.name, kind: m[1] as 'daily' | 'weekly' | 'evening', day: m[3] })
  }
  return out.sort((a, b) => (a.day < b.day ? 1 : -1))
}
/** one kept copy, as a file to save */
export async function crmCopy(name: string): Promise<Blob | null> {
  const sb = backendOn ? await getClient() : null
  if (!sb) return null
  const { data, error } = await sb.storage.from('reports').download(`customers/sent/${name}`)
  return error || !data ? null : data
}

/** a weekly or monthly report of one branch, built again by the server (edge function report-pdf, 2026-12-02); managers only */
export type ReportResult = { ok: boolean; file?: string; pdf?: string; reason?: string; message?: string }
export async function reportPdf(kind: 'weekly' | 'monthly', end: string, branch: string): Promise<ReportResult> {
  const sb = backendOn ? await getClient() : null
  if (!sb) return { ok: false, reason: 'no_backend' }
  const { data, error } = await sb.functions.invoke('report-pdf', { body: { kind, end, branch } })
  if (error) {
    // a refusal comes back as an error with the server's answer in it
    const body = await (error as { context?: Response }).context?.json?.().catch(() => null)
    return { ok: false, reason: (body as { reason?: string } | null)?.reason ?? 'unreachable', message: error.message }
  }
  return (data as ReportResult) ?? { ok: false, reason: 'unreachable' }
}

/** one company's statement from the server, the same PDF as the midnight one ('' = no company; 2026-11-03): the file, or sent to the owner */
export type StatementResult = { ok: boolean; file?: string; pdf?: string; sent?: boolean; reason?: string; message?: string }
export async function companyStatement(branch: string, from: string, to: string, company: string, send: boolean, phone = ''): Promise<StatementResult> {
  const sb = backendOn ? await getClient() : null
  if (!sb) return { ok: false, reason: 'no_backend' }
  const { data, error } = await sb.functions.invoke('delivery-statement', { body: { branch, from, to, company, send, phone } })
  if (error) return { ok: false, reason: 'unreachable', message: error.message }
  return (data as StatementResult) ?? { ok: false, reason: 'unreachable' }
}

/** merge `absorb` into `keep` (same customer, both open; database function merge_orders, 2026-10-24); null when done,
 *  else the database's reason. The live channel brings both changed orders to every dashboard. */
export async function mergeOrders(keep: Order, absorb: Order): Promise<string | null> {
  const sb = backendOn ? await getClient() : null
  if (!sb || !keep.uid || !absorb.uid) return 'no backend'
  const { error } = await sb.rpc('merge_orders', { keep_uid: keep.uid, absorb_uid: absorb.uid })
  if (error) { console.warn('[backend] could not merge the orders:', error.message); return error.message }
  return null
}

/** the stock log (owner, 2026-12-12): each time one of the branch's items went out of stock or came back, oldest
 *  first, from `from` to `to`. It starts on the day the log was added. Null when it cannot be read. */
export type StockLogRow = { id: number; item: string; went: 'off' | 'on'; at: number; until?: number; by?: string }
export async function readStockLog(branch: string, from: Date, to: Date): Promise<StockLogRow[] | null> {
  const sb = backendOn ? await getClient() : null
  if (!sb) return null
  const { data, error } = await sb.from('stock_log').select('id,item,went,at,until,by_name')
    .eq('branch', branch).gte('at', from.toISOString()).lt('at', to.toISOString()).order('at', { ascending: true }).limit(2000)
  if (error) { console.warn('[backend] stock log not read:', error.message); return null }
  type Row = { id: number; item: string; went: 'off' | 'on'; at: string; until: string | null; by_name: string | null }
  return (data as Row[]).map((r) => ({ id: r.id, item: r.item, went: r.went, at: Date.parse(r.at), until: r.until ? Date.parse(r.until) : undefined, by: r.by_name ?? undefined }))
}

/** the manager's standing note for the customers reports' AI analyst (2026-12-23), one per branch; the database lets
 *  only a manager of the branch read or write it. Null when it cannot be read. */
export async function readCrmNote(branch: string): Promise<{ note: string; at: number | null } | null> {
  const sb = backendOn ? await getClient() : null
  if (!sb) return null
  const { data, error } = await sb.from('crm_notes').select('note,updated_at').eq('branch', branch).maybeSingle()
  if (error) { console.warn('[backend] AI notes not read:', error.message); return null }
  return data ? { note: (data as { note: string }).note, at: Date.parse((data as { updated_at: string }).updated_at) } : { note: '', at: null }
}
export async function saveCrmNote(branch: string, note: string): Promise<number | null> {
  const sb = backendOn ? await getClient() : null
  if (!sb) return null
  const at = new Date()
  const { error } = await sb.from('crm_notes').upsert({ branch, note: note.trim().slice(0, 2000), updated_at: at.toISOString() }, { onConflict: 'branch' })
  if (error) { console.warn('[backend] AI notes not saved:', error.message); return null }
  return at.getTime()
}

/** the WhatsApp log (decision 205): the branch's messages to drivers on one day, newest first, with what Meta
 *  reported for each (sent / delivered / read / failed). Null when there is no backend or it cannot be read. */
export type WaLogRow = {
  id: number; code: string; driver: string; to: string; template: string; status: 'sent' | 'delivered' | 'read' | 'failed'
  error?: string; at: number; deliveredAt?: number; readAt?: number; failedAt?: number
}
export async function readWaLog(branch: string, day: Date): Promise<WaLogRow[] | null> {
  const sb = backendOn ? await getClient() : null
  if (!sb) return null
  const from = new Date(day.getFullYear(), day.getMonth(), day.getDate())
  const to = new Date(from.getTime() + 86400000)
  const { data, error } = await sb.from('wa_messages')
    .select('id,order_code,driver,to_number,template,status,error,created_at,delivered_at,read_at,failed_at')
    .eq('branch', branch).gte('created_at', from.toISOString()).lt('created_at', to.toISOString())
    .order('created_at', { ascending: false }).limit(300)
  if (error) { console.warn('[backend] whatsapp log not read:', error.message); return null }
  const ms = (t: string | null) => (t ? Date.parse(t) : undefined)
  type Row = { id: number; order_code: string; driver: string; to_number: string; template: string; status: WaLogRow['status']; error: string | null; created_at: string; delivered_at: string | null; read_at: string | null; failed_at: string | null }
  return (data as Row[]).map((r) => ({
    id: r.id, code: r.order_code, driver: r.driver, to: r.to_number, template: r.template, status: r.status,
    error: r.error ?? undefined, at: Date.parse(r.created_at), deliveredAt: ms(r.delivered_at), readAt: ms(r.read_at), failedAt: ms(r.failed_at),
  }))
}

/* A delivery order without a pin can take the pin of the same customer's earlier order at this branch, once staff
 * have confirmed with the customer that it is the same place (owner, 2026-10-27). The database checks it is the same
 * customer and branch (order_previous_pins / order_use_pin); the demo looks in this browser's orders. */
export type PrevPin = { code: string; at: number; address?: string; location: GeoPoint }
/* Each order's answer is kept 2 seconds, and a lookup already on its way is shared (owner, 2026-11-02): on 2 Nov one computer
 * rebuilt its order cards and sent this 48,747 times in 20 minutes. The first lookup of an order still goes at once. */
const PIN_KEEP_MS = 2000
const pinLookups = new Map<string, { at: number; answer: Promise<PrevPin[] | null> }>() // at: when it came back, Infinity on the way
export function previousPins(o: Order): Promise<PrevPin[] | null> {
  if (!backendOn) return Promise.resolve(localPreviousPins(o))
  if (!o.uid) return Promise.resolve(null)
  const uid = o.uid
  const kept = pinLookups.get(uid)
  if (kept && (kept.at === Infinity || Date.now() - kept.at < PIN_KEEP_MS)) return kept.answer
  if (pinLookups.size > 200) pinLookups.clear()
  const entry = { at: Infinity, answer: readPreviousPins(uid) }
  pinLookups.set(uid, entry)
  void entry.answer.finally(() => { entry.at = Date.now() })
  return entry.answer
}
async function readPreviousPins(uid: string): Promise<PrevPin[] | null> {
  const sb = await getClient()
  if (!sb) return null
  const { data, error } = await sb.rpc('order_previous_pins', { p_uid: uid })
  if (error) { console.warn('[backend] previous pins not read:', error.message); return null }
  type Row = { code: string; created_at: string; address: string | null; location: GeoPoint }
  return (data as Row[]).map((r) => ({ code: r.code, at: Date.parse(r.created_at), address: r.address || undefined, location: r.location }))
}
export async function applyPreviousPin(o: Order, pin: PrevPin): Promise<boolean> {
  if (!backendOn) { setOrderPinLocal(o.id, pin.location, pin.code); return true }
  const sb = await getClient()
  if (!sb || !o.uid || !o.delivery) return false
  const { error } = await sb.rpc('order_use_pin', { p_uid: o.uid, p_from: pin.code })
  if (error) { console.warn('[backend] pin not added:', error.message); return false }
  upsert({ ...o, delivery: { ...o.delivery, location: pin.location }, locationFrom: pin.code }) // at once on screen; the live channel confirms
  return true
}
