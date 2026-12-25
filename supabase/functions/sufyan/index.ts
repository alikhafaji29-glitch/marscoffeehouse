// Mars CoffeeHouse — sends a Kirkuk delivery order to Sufyan Delivery ("Al-Hut"), the company that delivers the Kirkuk
// branch's website orders (owner, 2026-12-25). Their guide: https://sufianwithalhut.github.io/restaurant-api.html
// The dashboard calls it when staff accept a delivery order, and from the order card's Sufyan button; Sufyan then looks
// for a captain, and tells sufyan-webhook each change (captain assigned, picked up, delivered…).
//
// Kirkuk only: an Erbil order is refused here whatever the page asks.
//
// Who may call: signed-in staff only, for an order of their own branch (the owner: any branch); checked here with the
// caller's own session (deployed with verify_jwt off, like send-whatsapp), so customers' sessions are refused.
//
// Secrets (Supabase → Edge Functions → Secrets, set by the owner, never in the code or the site):
//   SUFYAN_API_KEY          the connection key from Sufyan's message (hut_live_…)
//   SUFYAN_WEBHOOK_SECRET   the notifications secret (hut_whsec_…), used by sufyan-webhook
//   SUFYAN_LIVE             "1" = real orders. Anything else, or missing = Sufyan's test mode: every order goes with
//                           "test": true, so it is checked and shown back as the captain would see it, nothing is
//                           created and no captain is called. Start there.
//   SUFYAN_BASE             optional: the API address, if Sufyan ever moves it
//
// body { order_uid, action }:
//   send    a new order (POST /v1/orders), or the whole order again once Sufyan has it (PUT /v1/orders/{ref}): the
//           same press after staff changed the address, the pin or the price. ref = the order's own code, so sending
//           twice never makes two orders.
//   cancel  POST /v1/orders/{ref}/cancel (refused by Sufyan once the captain has picked it up)
//   status  GET /v1/orders/{ref}: what Sufyan says now, for a notification that went missing
// and two with no order, for Kirkuk's staff and the owner:
//   ping     GET /v1/ping: is the key right, which restaurant it belongs to, where Sufyan sends its notifications
//   webhook  POST /v1/webhook: tells Sufyan to send its notifications to sufyan-webhook
// What comes back is kept on the order (orders.dispatch), which only this function and sufyan-webhook can write.
import { createClient } from 'npm:@supabase/supabase-js@2'

const BASE = (Deno.env.get('SUFYAN_BASE') ?? 'https://europe-west1-sufyan-delivery.cloudfunctions.net/restaurantApi').replace(/\/+$/, '')
const BRANCH = 'kirkuk'
const COURIER = 'Sufyan' // the name the order carries in the Deliveries report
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
  area: string | null; area_fee: number | null // the area the customer picked from Sufyan's price list, and its fee (staff can change the fee)
  dispatch: Dispatch | null
}
export type Dispatch = {
  by: 'sufyan'; id?: string; status?: string; status_ar?: string; captain?: { name?: string; phone?: string } | null
  fee?: number | null; area?: string | null; area_matched?: string | null; test?: boolean; at: number
  error?: string | null; cancelled_by?: string | null
  reply?: unknown // a test send only: Sufyan's whole answer, to see how it reads the address and prices the trip
}
type HutReply = {
  ok?: boolean; order_id?: string; status?: string; status_ar?: string; duplicate?: boolean
  area?: string | null; area_matched?: string | null; delivery_fee?: number | null; captain?: { name?: string; phone?: string } | null
  cancelled_by?: string | null; restaurant?: unknown; webhook?: unknown; preview?: HutReply; error?: { code?: string; message?: string; message_ar?: string; field?: string }
}

/** Iraqi mobiles as Sufyan wants them: 0750 123 4567, 750 123 4567, +964 750… → 07501234567 */
function phone(raw: string): string {
  let d = raw.replace(/\D/g, '')
  if (d.startsWith('00964')) d = d.slice(5)
  else if (d.startsWith('964')) d = d.slice(3)
  if (d.length === 10 && d.startsWith('7')) d = '0' + d
  return d
}
/** "Caesar Sandwich · Combo 1 ×2" → { name, qty }; null when a line is not written that way */
function line(s: string): { name: string; qty: number } | null {
  const m = /^(.*\S)\s*[×x]\s*(\d{1,3})$/.exec(s.trim())
  if (!m) return null
  const qty = Number(m[2])
  return qty > 0 ? { name: m[1].slice(0, 200), qty } : null
}
/** the order as Sufyan takes it (their guide, section 3) */
function payload(o: OrderRow, test: boolean) {
  const lines = (o.items ?? []).map(line)
  const whole = lines.length > 0 && lines.length <= 60 && lines.every(Boolean)
  return {
    ref: o.code,
    customer: { phone: phone(o.delivery_phone || o.customer_phone || ''), ...(o.customer_name && { name: o.customer_name.slice(0, 80) }) },
    address: (o.address ?? '').trim() || (o.location ? 'الموقع على الخريطة' : ''),
    ...(whole ? { items: lines } : { details: (o.items ?? []).join('\n').slice(0, 2000) }),
    // what the captain takes at the door: nothing for an order paid by wallet, or a free one sent to make up for another
    total: o.pay === 'wallet' || o.replenish ? 0 : Math.max(0, Math.round(o.total)),
    ...(o.area && { area: o.area }),
    ...(o.area_fee && { delivery_fee: o.area_fee }),
    ...(o.location && { location: { lat: o.location.lat, lng: o.location.lng } }),
    ...(o.note && { notes: o.note.slice(0, 500) }),
    ...(test && { test: true }),
  }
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
  const action = body.action === 'cancel' || body.action === 'status' || body.action === 'ping' || body.action === 'webhook' ? body.action : 'send'
  const noOrder = action === 'ping' || action === 'webhook'
  if (!noOrder && (!body.order_uid || !/^[0-9a-f-]{36}$/i.test(body.order_uid))) return json(400, { ok: false, reason: 'bad_request' })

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
  const key = Deno.env.get('SUFYAN_API_KEY')
  const live = Deno.env.get('SUFYAN_LIVE') === '1'
  const call = async (method: string, path: string, data?: unknown): Promise<{ status: number; res: HutReply }> => {
    try {
      const r = await fetch(BASE + path, {
        method,
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        ...(data !== undefined && { body: JSON.stringify(data) }),
        signal: AbortSignal.timeout(20000),
      })
      return { status: r.status, res: await r.json().catch(() => ({})) as HutReply }
    } catch (e) {
      return { status: 0, res: { ok: false, error: { code: 'unreachable', message: String((e as Error)?.message ?? e) } } }
    }
  }
  if (noOrder) {
    if (staff.branch && staff.branch !== BRANCH) return json(403, { ok: false, reason: 'not_staff' })
    if (!key) return json(200, { ok: false, reason: 'not_configured' })
    const ours = `${Deno.env.get('SUPABASE_URL')}/functions/v1/sufyan-webhook`
    const { status, res } = action === 'webhook' ? await call('POST', '/v1/webhook', { url: ours }) : await call('GET', '/v1/ping')
    const good = status >= 200 && status < 300 && res.ok !== false
    return json(200, {
      ok: good, live, secret: !!Deno.env.get('SUFYAN_WEBHOOK_SECRET'), restaurant: res.restaurant ?? null, webhook: res.webhook ?? null, ours,
      ...(!good && { reason: res.error?.code ?? `http_${status}`, message: (res.error?.message_ar || res.error?.message || '').slice(0, 300) }),
    })
  }
  const { data: o } = await sb.from('orders')
    .select('uid,code,branch,customer_name,customer_phone,delivery_phone,address,location,items,total,pay,fulfil,status,note,courier,replenish,dispatch,area,area_fee')
    .eq('uid', body.order_uid).maybeSingle<OrderRow>()
  if (!o || (staff.branch && staff.branch !== o.branch)) return json(404, { ok: false, reason: 'no_order' })
  if (o.branch !== BRANCH) return json(200, { ok: false, reason: 'branch' })
  if (o.fulfil !== 'delivery') return json(200, { ok: false, reason: 'not_delivery' })

  if (!key) return json(200, { ok: false, reason: 'not_configured' })
  const had = o.dispatch?.by === 'sufyan' && !o.dispatch.test && !!o.dispatch.id // Sufyan really has this order
  if (action === 'send' && (o.status === 'delivered' || o.status === 'cancelled')) return json(200, { ok: false, reason: 'closed' })
  if (action !== 'send' && !had) return json(200, { ok: false, reason: 'not_sent' })

  const ref = encodeURIComponent(o.code)
  const { status, res: whole } =
    action === 'cancel' ? await call('POST', `/v1/orders/${ref}/cancel`, { reason: 'ألغاه المطعم' })
    : action === 'status' ? await call('GET', `/v1/orders/${ref}`)
    : had ? await call('PUT', `/v1/orders/${ref}`, payload(o, false))
    : await call('POST', '/v1/orders', payload(o, !live))

  const res: HutReply = whole.preview ? { ...whole, ...whole.preview } : whole // a test send answers one level down
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
  const good = status >= 200 && status < 300 && res.ok !== false
  const why = good ? null : (res.error?.message_ar || res.error?.message || res.error?.code || `HTTP ${status}`).slice(0, 300)
  const before: Partial<Dispatch> = o.dispatch?.by === 'sufyan' ? o.dispatch : {}
  // a failed call keeps what was known and adds the reason; a test never overwrites a real order's state
  const dispatch: Dispatch = good
    ? {
        by: 'sufyan',
        id: res.order_id ?? before.id,
        status: action === 'cancel' ? 'cancelled' : res.status ?? before.status,
        status_ar: res.status_ar ?? (action === 'cancel' ? 'أُلغي' : before.status_ar),
        captain: res.captain ?? before.captain ?? null,
        fee: res.delivery_fee ?? before.fee ?? null,
        area: res.area ?? before.area ?? null,
        area_matched: res.area_matched !== undefined ? res.area_matched : before.area_matched ?? null,
        ...(action === 'cancel' && { cancelled_by: 'restaurant' }),
        ...(action !== 'cancel' && res.cancelled_by && { cancelled_by: res.cancelled_by }),
        ...(!had && !live && action === 'send' && { test: true }),
        at: Date.now(),
        error: null,
      }
    : { ...before, by: 'sufyan', ...(!had && !live && { test: true }), at: Date.now(), error: why }
  if (dispatch.test) { const raw = JSON.stringify(whole); dispatch.reply = raw.length <= 6000 ? whole : raw.slice(0, 6000) }
  const patch: Record<string, unknown> = { dispatch }
  // a real order Sufyan took: it is theirs in the Deliveries report, unless staff already named another company
  if (good && action === 'send' && live && !o.courier) patch.courier = COURIER
  const { error: saveErr } = await admin.from('orders').update(patch).eq('uid', o.uid)
  if (saveErr) console.warn('[sufyan] state not saved:', saveErr.message)
  if (!good) console.warn(`[sufyan] ${action} ${o.code} refused:`, status, why)
  return json(200, { ok: good, ...(!good && { reason: res.error?.code ?? 'sufyan', message: why }), test: !!dispatch.test, dispatch })
})
