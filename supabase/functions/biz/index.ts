// Mars CoffeeHouse — sends an Erbil delivery order to Biz, the company that delivers the Erbil branch's website orders
// (owner, 2026-12-28; their guide: "Biz Order API — Integration Guide", version 1.0, December 2026).
// The dashboard calls it from the order card's Biz button. Biz's office approves the order by hand, then looks for a
// driver. Biz has no notifications in this version, so the dashboard asks for the state (action "status") while the
// order is on its way.
//
// Erbil only: a Kirkuk order is refused here whatever the page asks (Kirkuk's go to Sufyan, supabase/functions/sufyan).
// There is no test mode at Biz: every order sent is a real one in their office.
//
// Who may call: signed-in staff only, for an order of their own branch (the owner: any branch); checked here with the
// caller's own session (deployed with verify_jwt off, like sufyan), so customers' sessions are refused.
//
// Secrets (Supabase → Edge Functions → Secrets, set by the owner, never in the code or the site):
//   BIZ_API_KEY   the key from Biz (bizk_…)
//   BIZ_BASE      optional: the API address, if Biz ever moves it
//
// body { order_uid, action }:
//   send    POST /orders. reference = the order's own code, so sending twice never makes two orders (Biz answers
//           with the one it has). Biz does not change an order it already has: to change one, cancel and send again.
//   cancel  POST /orders/{id}/cancel (refused by Biz once the driver has picked it up)
//   status  GET /orders/{id}: what Biz says now
// and one with no order, for Erbil's staff and the owner:
//   ping    GET /ping: is the key right, which shop it belongs to, is Biz open now, its area and allowed fees
// What comes back is kept on the order (orders.dispatch, by: "biz"), which only the server can write.
import { createClient } from 'npm:@supabase/supabase-js@2'

const BASE = (Deno.env.get('BIZ_BASE') ?? 'https://api.biziraq.com/api/partner/v1').replace(/\/+$/, '')
const BRANCH = 'erbil'
const COURIER = 'Biz' // the name the order carries in the Deliveries report
const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
const originOk = (o: string | null) => !allowed.length || (o !== null && allowed.includes(o))
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && originOk(o) ? o : allowed[0] ?? '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
  vary: 'origin',
})

type OrderRow = {
  uid: string; code: string; branch: string; customer_name: string | null; customer_phone: string | null; delivery_phone: string | null
  address: string | null; location: { lat: number; lng: number } | null; items: string[]; total: number; pay: string | null
  fulfil: string; status: string; note: string | null; courier: string | null; replenish: unknown | null
  area_fee: number | null
  dispatch: Dispatch | null
}
export type Dispatch = {
  by: 'biz' | 'sufyan'; id?: string; status?: string; captain?: { name?: string; phone?: string } | null
  fee?: number | null; collect?: number | null; tracking?: string | null; approved?: boolean; can_cancel?: boolean
  cancel_reason?: string | null; cancelled_by?: string | null; test?: boolean; at: number; error?: string | null
}
type BizOrder = {
  id?: number | string; reference?: string; stage?: string; approved?: boolean; cancel_reason?: string | null
  amounts?: { delivery_fee?: number; collect_from_customer?: number } | null
  driver?: { name?: string; phone?: string } | null; tracking_url?: string | null; can_cancel?: boolean; duplicate?: boolean
  // an error, or /ping
  message?: string; code?: string; opens_at?: string | null; distance_km?: number; radius_km?: number; allowed?: number[]; errors?: unknown
  ok?: boolean; business?: unknown; ordering?: unknown; service_area?: unknown; delivery_fee_options?: unknown; service_fee_on_customer?: unknown; server_time?: unknown
}

/** "Caesar Sandwich · Combo 1 ×2" → { name, quantity }; null when a line is not written that way */
function line(s: string): { name: string; quantity: number } | null {
  const m = /^(.*\S)\s*[×x]\s*(\d{1,3})$/.exec(s.trim())
  if (!m) return null
  const quantity = Number(m[2])
  return quantity > 0 ? { name: m[1].slice(0, 200), quantity } : null
}
/** the order as Biz takes it (their guide, section 4) */
function payload(o: OrderRow) {
  const lines = (o.items ?? []).map(line)
  const whole = lines.length > 0 && lines.length <= 60 && lines.every(Boolean)
  // nothing to collect for an order paid by wallet, or a free one sent to make up for another
  const prepaid = o.pay === 'wallet' || !!o.replenish
  const rest = whole ? '' : (o.items ?? []).join('\n')
  const note = [o.note ?? '', rest].filter(Boolean).join('\n').slice(0, 600)
  return {
    reference: o.code,
    customer_phone: (o.delivery_phone || o.customer_phone || '').trim(),
    ...(o.customer_name && { customer_name: o.customer_name.slice(0, 120) }),
    goods_amount: Math.max(0, Math.round(o.total)),
    ...((o.address ?? '').trim() && { address: o.address!.trim().slice(0, 1000) }),
    ...(o.location && { latitude: o.location.lat, longitude: o.location.lng }),
    ...(o.area_fee && { delivery_fee: o.area_fee }),
    payment_method: prepaid ? 'prepaid' : 'cash',
    ...(whole && { items: lines }),
    ...(note && { note }),
  }
}
/** Biz's reason, in words staff can act on */
function why(status: number, res: BizOrder): string {
  const more = res.code === 'outside_service_area' && res.distance_km != null ? ` (${res.distance_km} km, limit ${res.radius_km} km)`
    : res.code === 'biz_closed' && res.opens_at ? ` (opens ${res.opens_at})`
    : res.code === 'delivery_fee_not_allowed' && res.allowed ? ` (allowed: ${res.allowed.join(', ')})`
    : res.code === 'validation_failed' && res.errors ? ` ${JSON.stringify(res.errors).slice(0, 160)}` : ''
  return ((res.message || res.code || `HTTP ${status}`) + more).slice(0, 300)
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin')
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(origin), 'content-type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) })
  if (req.method !== 'POST') return json(405, { ok: false, reason: 'post_only' })
  if (!originOk(origin)) return json(403, { ok: false, reason: 'origin' })

  const auth = req.headers.get('authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return json(401, { ok: false, reason: 'not_signed_in' })
  let body: { order_uid?: string; action?: string }
  try { body = await req.json() } catch { return json(400, { ok: false, reason: 'bad_request' }) }
  const action = body.action === 'cancel' || body.action === 'status' || body.action === 'ping' ? body.action : 'send'
  if (action !== 'ping' && (!body.order_uid || !/^[0-9a-f-]{36}$/i.test(body.order_uid))) return json(400, { ok: false, reason: 'bad_request' })

  // read as the caller, so the database's row rules apply
  const apikey = Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || ''
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, apikey, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: u } = await sb.auth.getUser()
  if (!u?.user || u.user.is_anonymous) return json(403, { ok: false, reason: 'not_staff' })
  const { data: staff } = await sb.from('staff').select('branch').eq('user_id', u.user.id).maybeSingle()
  if (!staff) return json(403, { ok: false, reason: 'not_staff' })
  const key = Deno.env.get('BIZ_API_KEY')
  const call = async (method: string, path: string, data?: unknown): Promise<{ status: number; res: BizOrder }> => {
    for (let tries = 0; ; tries++) {
      try {
        const r = await fetch(BASE + path, {
          method,
          headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(data !== undefined && { 'content-type': 'application/json' }) },
          ...(data !== undefined && { body: JSON.stringify(data) }),
          signal: AbortSignal.timeout(20000),
        })
        // "the same order is being recorded at this very moment" and "too many calls": their guide says repeat
        if ((r.status === 409 || r.status === 429) && tries < 2) { await new Promise((ok) => setTimeout(ok, 1500)); continue }
        return { status: r.status, res: await r.json().catch(() => ({})) as BizOrder }
      } catch (e) {
        return { status: 0, res: { code: 'unreachable', message: String((e as Error)?.message ?? e) } }
      }
    }
  }
  if (action === 'ping') {
    if (staff.branch && staff.branch !== BRANCH) return json(403, { ok: false, reason: 'not_staff' })
    if (!key) return json(200, { ok: false, reason: 'not_configured' })
    const { status, res } = await call('GET', '/ping')
    const good = status >= 200 && status < 300 && res.ok !== false
    return json(200, good
      ? { ok: true, business: res.business ?? null, ordering: res.ordering ?? null, service_area: res.service_area ?? null, delivery_fee_options: res.delivery_fee_options ?? null, service_fee_on_customer: res.service_fee_on_customer ?? null, server_time: res.server_time ?? null }
      : { ok: false, reason: res.code ?? `http_${status}`, message: why(status, res) })
  }
  const { data: o } = await sb.from('orders')
    .select('uid,code,branch,customer_name,customer_phone,delivery_phone,address,location,items,total,pay,fulfil,status,note,courier,replenish,dispatch,area_fee')
    .eq('uid', body.order_uid).maybeSingle<OrderRow>()
  if (!o || (staff.branch && staff.branch !== o.branch)) return json(404, { ok: false, reason: 'no_order' })
  if (o.branch !== BRANCH) return json(200, { ok: false, reason: 'branch' })
  if (o.fulfil !== 'delivery') return json(200, { ok: false, reason: 'not_delivery' })

  if (!key) return json(200, { ok: false, reason: 'not_configured' })
  const before: Partial<Dispatch> = o.dispatch?.by === 'biz' ? o.dispatch : {}
  const had = !!before.id // Biz has this order
  if (action === 'send' && (o.status === 'delivered' || o.status === 'cancelled')) return json(200, { ok: false, reason: 'closed' })
  if (action !== 'send' && !had) return json(200, { ok: false, reason: 'not_sent' })

  // a send after Biz cancelled the order: their rule is a new reference, so the code gets a number (A-123 → A-123-45678)
  const again = action === 'send' && had && before.status === 'cancelled'
  const id = encodeURIComponent(String(before.id ?? ''))
  const { status, res } =
    action === 'cancel' ? await call('POST', `/orders/${id}/cancel`, { reason: 'Cancelled by the branch' })
    : action === 'status' ? await call('GET', `/orders/${id}`)
    : await call('POST', '/orders', again ? { ...payload(o), reference: `${o.code}-${Math.floor(Date.now() / 1000) % 100000}` } : payload(o))

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
  const good = status >= 200 && status < 300 && !!res.stage
  const reason = good ? null : why(status, res)
  // a failed call keeps what was known and adds the reason
  const dispatch: Dispatch = good
    ? {
        by: 'biz',
        id: res.id != null ? String(res.id) : before.id,
        status: res.stage,
        approved: !!res.approved,
        captain: res.driver ?? null,
        fee: res.amounts?.delivery_fee ?? null,
        collect: res.amounts?.collect_from_customer ?? null,
        tracking: res.tracking_url ?? null,
        can_cancel: !!res.can_cancel,
        cancel_reason: res.cancel_reason ?? null,
        ...(action === 'cancel' && { cancelled_by: 'restaurant' }),
        ...(action !== 'cancel' && before.cancelled_by && res.stage === 'cancelled' && { cancelled_by: before.cancelled_by }),
        at: Date.now(),
        error: null,
      }
    : { ...before, by: 'biz', at: Date.now(), error: reason }
  const patch: Record<string, unknown> = { dispatch }
  // the order follows the driver, as Kirkuk's do with Sufyan: picked up = On the way, handed over = Delivered
  if (good && action !== 'cancel' && o.status !== 'cancelled' && o.status !== 'delivered') {
    if (res.stage === 'on_the_way' && o.status !== 'onway') patch.status = 'onway'
    if (res.stage === 'delivered') patch.status = 'delivered'
  }
  // an order Biz took: it is theirs in the Deliveries report, unless staff already named another company
  if (good && action === 'send' && !o.courier) patch.courier = COURIER
  // a status question that changed nothing is not written again (every dashboard open on the order asks)
  const same = action === 'status' && good && before.status === dispatch.status && before.approved === dispatch.approved && !before.error
    && (before.captain?.phone ?? '') === (dispatch.captain?.phone ?? '') && (before.tracking ?? null) === dispatch.tracking && before.can_cancel === dispatch.can_cancel
  if (!same || patch.status) {
    const { error: saveErr } = await admin.from('orders').update(patch).eq('uid', o.uid)
    if (saveErr) console.warn('[biz] state not saved:', saveErr.message)
  }
  if (!good) console.warn(`[biz] ${action} ${o.code} refused:`, status, reason)
  return json(200, { ok: good, ...(!good && { reason: res.code ?? 'biz', message: reason }), dispatch: same ? o.dispatch : dispatch })
})
