// Mars CoffeeHouse — Sufyan Delivery's status notifications (owner, 2026-12-25). Sufyan calls this address each time a
// Kirkuk order it is delivering changes: a captain took it, he is at the branch, he picked it up, it was delivered, it
// was cancelled. Their guide, section 5: https://sufianwithalhut.github.io/restaurant-api.html
//
// What it does with each one:
//   every change        → kept on the order (orders.dispatch: status, the captain's name and number), so the order card
//                         on the dashboard shows it live
//   picked_up           → the order moves to "On the way" (if staff have not moved it there already)
//   delivered           → the order moves to "Delivered"
//   cancelled           → only shown on the card, with who cancelled: staff decide what happens to the order itself
// An order that is already cancelled or delivered here is never moved.
//
// Deployed with verify_jwt off: Sufyan sends no Supabase sign-in. The check is their signature, made with the
// SUFYAN_WEBHOOK_SECRET secret over "timestamp.body" (HMAC-SHA256, header X-Hut-Signature: sha256=…), and a timestamp
// (X-Hut-Timestamp, milliseconds) no older than 5 minutes. Without the secret every call is refused.
import { createClient } from 'npm:@supabase/supabase-js@2'

const BRANCH = 'kirkuk'
const KNOWN = ['searching', 'captain_assigned', 'at_restaurant', 'picked_up', 'delivered', 'cancelled']
const enc = new TextEncoder()

async function fromSufyan(raw: string, ts: string | null, header: string | null, secret: string): Promise<boolean> {
  if (!ts || !/^\d{10,16}$/.test(ts) || Math.abs(Date.now() - Number(ts)) > 5 * 60 * 1000) return false
  if (!header?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}.${raw}`)))
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('')
  const got = header.slice(7).toLowerCase()
  if (got.length !== hex.length) return false
  let diff = 0
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ got.charCodeAt(i)
  return diff === 0
}

type Event = {
  event?: string; order_id?: string; ref?: string; status?: string; status_ar?: string
  captain?: { name?: string; phone?: string } | null; cancelled_by?: string; at?: string
}
type OrderRow = { uid: string; code: string; status: string; fulfil: string; dispatch: Record<string, unknown> | null }

Deno.serve(async (req: Request) => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  if (req.method !== 'POST') return json(405, { ok: false })
  const secret = Deno.env.get('SUFYAN_WEBHOOK_SECRET')
  if (!secret) return json(503, { ok: false, reason: 'not_configured' })
  const raw = await req.text()
  if (raw.length > 20000) return json(413, { ok: false })
  if (!(await fromSufyan(raw, req.headers.get('x-hut-timestamp'), req.headers.get('x-hut-signature'), secret))) return json(401, { ok: false, reason: 'signature' })

  let e: Event
  try { e = JSON.parse(raw) } catch { return json(400, { ok: false }) }
  // anything that is not an order's status (a test call, a new kind of event) is accepted and ignored
  if (e.event !== 'order.status' || typeof e.ref !== 'string' || !/^[A-Za-z0-9._\-#:]{1,64}$/.test(e.ref) || !KNOWN.includes(e.status ?? '')) return json(200, { ok: true, ignored: true })

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: o, error } = await db.from('orders').select('uid,code,status,fulfil,dispatch').eq('code', e.ref).eq('branch', BRANCH).maybeSingle<OrderRow>()
  if (error) { console.warn('[sufyan-webhook] could not read the order:', error.message); return json(500, { ok: false }) } // Sufyan tries once more
  if (!o) return json(200, { ok: true, ignored: true }) // not one of ours: nothing to try again

  const before = o.dispatch ?? {}
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined)
  const captain = e.captain && typeof e.captain === 'object' ? { name: str(e.captain.name, 80), phone: str(e.captain.phone, 20) } : undefined
  const dispatch = {
    ...before,
    by: 'sufyan',
    id: str(e.order_id, 80) ?? before.id,
    status: e.status,
    status_ar: str(e.status_ar, 200) ?? null,
    ...(captain && { captain }),
    ...(e.status === 'cancelled' && { cancelled_by: str(e.cancelled_by, 20) ?? null }),
    test: false,
    at: Date.now(),
    error: null,
  }
  const patch: Record<string, unknown> = { dispatch }
  const open = o.status !== 'cancelled' && o.status !== 'delivered'
  if (open && o.fulfil === 'delivery') {
    if (e.status === 'picked_up' && o.status !== 'onway') patch.status = 'onway'
    if (e.status === 'delivered') patch.status = 'delivered'
  }
  const { error: saveErr } = await db.from('orders').update(patch).eq('uid', o.uid)
  if (saveErr) { console.warn('[sufyan-webhook] not saved:', saveErr.message); return json(500, { ok: false }) }
  return json(200, { ok: true })
})
