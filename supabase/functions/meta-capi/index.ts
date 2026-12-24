// Mars CoffeeHouse: the server-side copy of the Meta Pixel's Purchase event (Meta Conversions API), asked for by Mars's
// ads manager (2026-12-23). KIRKUK ONLY: the pixel belongs to the ad account that advertises Kirkuk; Erbil has its own.
//
// The site calls this once an order has reached the database, with nothing but the order's identity (`uid`) and the
// browser's two Meta cookies. Everything Meta is told about the order is read HERE from the database (branch, total,
// number of items), so the endpoint cannot be used to report made-up purchases: no order, no event. The event carries
// the order's uid as its event ID, the same ID the browser's pixel sends, so Meta counts the two as one purchase
// (deduplication), and counts the order even when a browser blocks the pixel.
//
// What Meta receives: the total, the number of items, the page's address, the visitor's IP address and browser name
// (Meta requires both for website events) and the pixel's own cookies. Never the customer's name, phone or address.
//
// Secrets (Supabase → Edge Functions → Secrets, never in the code): META_CAPI_TOKEN (the dataset's access token),
// optional ALLOWED_ORIGINS. Deployed with verify_jwt off: guests order without signing in.

const PIXEL_ID = '1684785945470441' // public: it is in every page that carries the pixel
const GRAPH = 'https://graph.facebook.com/v24.0'
const BRANCH = 'kirkuk'
const FRESH_MS = 2 * 60 * 60 * 1000 // only an order placed in the last two hours is reported
const PER_MINUTE = 10
const SITES = ['https://www.marscoffeehouse.com', 'https://marscoffeehouse.com', 'https://test.marscoffeehouse.pages.dev']

const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
const originOk = (o: string | null) => !allowed.length || (o !== null && allowed.includes(o))
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && originOk(o) ? o : allowed[0] ?? '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type, authorization, apikey, x-client-info',
  vary: 'origin',
})
const hits = new Map<string, number[]>()
const limited = (ip: string) => {
  const now = Date.now()
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000)
  recent.push(now)
  hits.set(ip, recent)
  return recent.length > PER_MINUTE
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const COOKIE = /^fb\.\d\.\d{6,20}\.[\w.-]{1,300}$/ // Meta's _fbp / _fbc format
const TEST = /^TEST\d{1,12}$/ // a "Test events" code from Events Manager: the event shows there and is not counted

type Row = { uid: string; branch: string; total: number; status: string; created_at: string; items: unknown }

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin')
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(origin), 'content-type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) })
  if (req.method !== 'POST') return json(405, { error: 'POST only' })
  if (!originOk(origin)) return json(403, { error: 'origin not allowed' })
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || ''
  if (limited(ip || 'unknown')) return json(429, { error: 'too many requests' })

  const token = Deno.env.get('META_CAPI_TOKEN')?.trim()
  const dbUrl = Deno.env.get('SUPABASE_URL'), dbKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!token || !dbUrl || !dbKey) return json(503, { error: 'not set up' })

  let b: { uid?: unknown; fbp?: unknown; fbc?: unknown; url?: unknown; test?: unknown }
  try { b = await req.json() } catch { return json(400, { error: 'bad request' }) }
  const uid = typeof b.uid === 'string' && UUID.test(b.uid) ? b.uid : ''
  if (!uid) return json(400, { error: 'bad order' })

  // the order, as the database has it
  const r = await fetch(`${dbUrl}/rest/v1/orders?uid=eq.${uid}&select=uid,branch,total,status,created_at,items&limit=1`, { headers: { apikey: dbKey, authorization: `Bearer ${dbKey}` } })
  if (!r.ok) return json(502, { error: 'order not read' })
  const o = (await r.json() as Row[])[0]
  if (!o) return json(404, { error: 'no such order' })
  if (o.branch !== BRANCH) return json(200, { sent: false, why: 'branch' })
  if (o.status === 'cancelled') return json(200, { sent: false, why: 'cancelled' })
  const at = Date.parse(o.created_at)
  if (!(Date.now() - at < FRESH_MS)) return json(200, { sent: false, why: 'old' })

  const str = (v: unknown, re: RegExp) => (typeof v === 'string' && re.test(v) ? v : undefined)
  const url = typeof b.url === 'string' && SITES.some((s) => b.url === s || (b.url as string).startsWith(s + '/')) ? (b.url as string).slice(0, 300).split('#')[0].split('?')[0] : SITES[0] + '/'
  const test = str(b.test, TEST)
  const event = {
    event_name: 'Purchase',
    event_time: Math.floor(at / 1000),
    event_id: o.uid,
    action_source: 'website',
    event_source_url: url,
    user_data: {
      ...(ip && { client_ip_address: ip }),
      client_user_agent: (req.headers.get('user-agent') ?? '').slice(0, 500),
      ...(str(b.fbp, COOKIE) && { fbp: b.fbp }),
      ...(str(b.fbc, COOKIE) && { fbc: b.fbc }),
    },
    custom_data: { currency: 'IQD', value: Number(o.total) || 0, content_type: 'product', num_items: Array.isArray(o.items) ? o.items.length : 1 },
  }
  const m = await fetch(`${GRAPH}/${PIXEL_ID}/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ data: [event], ...(test && { test_event_code: test }) }),
  })
  const out = await m.json().catch(() => ({})) as { events_received?: number; error?: { message?: string; code?: number; error_subcode?: number } }
  if (!m.ok) {
    console.warn('[meta-capi] refused', m.status, out.error?.code, out.error?.error_subcode, out.error?.message)
    return json(502, { sent: false, why: 'meta', code: out.error?.code ?? m.status, message: out.error?.message?.slice(0, 200) })
  }
  return json(200, { sent: true, received: out.events_received ?? 0, ...(test && { test: true }) })
})
