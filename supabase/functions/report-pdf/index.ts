// Mars CoffeeHouse — a copy of the owner's weekly / monthly report as a PDF to download (owner, 2026-12-02: "can i see
// the monthly report that you sent on 1/12 to the owner?" → the sent PDF is not kept anywhere → "yes do 2": rebuild it
// on the server). Same figures and layout as period-report (whose code is copied here, unchanged; the midnight reports are
// not touched), but nothing is sent: the PDFs go to the private storage bucket `reports` and the answer gives a
// 10-minute download link for each. Header x-report-key (the vault key, as period-report); ?kind=weekly|monthly;
// ?end=YYYY-MM-DD is the day after the period, as period-report (monthly: any day of the next month).
// Also from the staff dashboard (owner: "yes, add it": Reports, Download report): POST { kind, end, branch } with a
// manager's sign-in (the owner's is every branch), or a role given the reports right, returns that branch's PDF as base64; nothing is stored.
import { createClient } from 'npm:@supabase/supabase-js@2'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { buildReport, stockOut } from './pdf.ts'
import type { Compare, Figures } from './pdf.ts'

const IRAQ = 3 * 3600 * 1000
const DAY = 24 * 3600 * 1000
const LIVE = Date.parse('2026-10-22T23:52:00Z') // the switch to this site, 23 Oct 02:52 Iraq
const FONT = 'https://cdn.jsdelivr.net/npm/vazirmatn@33.0.3/fonts/ttf/Vazirmatn-'
const BRANCH: Record<string, string> = { erbil: 'Erbil', kirkuk: 'Kirkuk' }
type Share = { kind: 'fixed' | 'pct' | 'fee' | 'both'; value: number; pct?: number }
type Driver = { name?: string; phone?: string; share?: Share }
type Row = {
  status: string; fulfil: string; total: number; items: string[]; created_at: string; customer_name: string | null; customer_phone: string | null
  delivery_phone: string | null; note: string | null; cancel_reason: string | null; history: { stage: string; at: number }[] | null
  courier: string | null; replenish: unknown | null; discount: { amount?: number } | null; offer: { fee?: number; name?: string; pre?: boolean; wantAt?: number } | null
}

const isTest = (o: Row) => [o.customer_name, o.note, o.cancel_reason].some((x) => /test/i.test(x ?? ''))
const shareOf = (o: Row, s?: Share) => (!s ? 0 : s.kind === 'fixed' ? s.value : s.kind === 'pct' ? Math.round((o.total * s.value) / 100) : s.kind === 'both' ? s.value + Math.round((o.total * (s.pct ?? 0)) / 100) : o.offer?.fee ?? 0)
const iso = (t: number) => new Date(t).toISOString().slice(0, 10) // of a time already moved to Iraq
// the moment an order is counted on (owner, 2026-11-23): a pre-order at the time it is for, every other order when placed
const forAt = (o: Row) => (o.offer?.pre && o.offer.wantAt) || Date.parse(o.created_at)
const dayOf = (o: Row) => iso(forAt(o) + IRAQ)
const hourOf = (o: Row) => new Date(forAt(o) + IRAQ).getUTCHours()
const phoneOf = (o: Row) => (o.delivery_phone || o.customer_phone || '').replace(/\D/g, '').slice(-9)
const short = (t: number, year = false) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(year && { year: 'numeric' }), timeZone: 'UTC' })
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 10) / 10 }
/** "Caesar Sandwich (12oz) · No sugar ×2" → ["Caesar Sandwich", 2] */
const lineOf = (line: string): [string, number] => {
  const m = /\s*×(\d+)\s*$/.exec(line)
  return [(m ? line.slice(0, m.index) : line).split(' · ')[0].replace(/\s*\([^)]*\)\s*$/, '').trim(), m ? Number(m[1]) : 1]
}
const itemCounts = (rows: Row[]) => { const c = new Map<string, number>(); for (const o of rows) for (const l of o.items ?? []) { const [n, q] = lineOf(l); c.set(n, (c.get(n) ?? 0) + q) } return c }
const bump = (m: Map<string, number>, k: string, by = 1) => m.set(k, (m.get(k) ?? 0) + by)

function compare(sold: Row[], before: Row[], label: string, days: number, beforeDays: number, kind: string): Compare {
  if (beforeDays < 7 || !before.length) return null
  const perDay = beforeDays < days - 3 // months differ by a few days; only a really shorter period is averaged
  const fix = (n: number, d: number) => (perDay ? n / d : n)
  const rev = (r: Row[]) => r.reduce((n, o) => n + o.total, 0)
  const a = itemCounts(before), b = itemCounts(sold)
  // only items that really sold: not "from 1 to 3 is +200%"
  const min = kind === 'weekly' ? 15 : 30
  const moves = [...new Set([...a.keys(), ...b.keys()])].filter((n) => (a.get(n) ?? 0) + (b.get(n) ?? 0) >= min && a.get(n))
    .map((n): [string, number, number] => [n, Math.round(fix(a.get(n)!, beforeDays)), Math.round(fix(b.get(n) ?? 0, days))])
  const growth = (x: [string, number, number]) => (x[2] - x[1]) / (x[1] || 1)
  return {
    label, perDay,
    sales: [['Orders', fix(before.length, beforeDays), fix(sold.length, days)], ['Revenue (IQD)', fix(rev(before), beforeDays), fix(rev(sold), days)]],
    up: moves.filter((x) => x[2] > x[1]).sort((x, y) => growth(y) - growth(x)).slice(0, 5),
    down: moves.filter((x) => x[2] < x[1]).sort((x, y) => growth(x) - growth(y)).slice(0, 5),
  }
}

function figures(kind: 'weekly' | 'monthly', branch: string, all: Row[], from: number, end: number, beforeFrom: number, period: string, beforeLabel: string, drivers: Driver[], phone: string, made: string): Figures {
  const real = (o: Row) => !isTest(o) && Date.parse(o.created_at) >= LIVE
  const rows = all.filter((o) => { const d = dayOf(o); return d >= iso(from) && d < iso(end) && real(o) })
  const earlier = all.filter((o) => { const d = dayOf(o); return d >= iso(beforeFrom) && d < iso(from) && real(o) })
  const cancelled = rows.filter((o) => o.status === 'cancelled')
  const live = rows.filter((o) => o.status !== 'cancelled')
  const sold = live.filter((o) => !o.replenish)
  const revenue = sold.reduce((n, o) => n + o.total, 0)
  const days: Figures['days'] = []
  for (let t = from; t < end; t += DAY) { const k = iso(t), ds = sold.filter((o) => dayOf(o) === k); if (t + IRAQ >= LIVE) days.push([k, ds.length, ds.reduce((n, o) => n + o.total, 0)]) }
  const hours = new Map<string, number>()
  for (const o of sold) bump(hours, String(hourOf(o)))
  const items = [...itemCounts(sold)]
  const combos = sold.filter((o) => o.offer)
  const why = new Map<string, number>()
  for (const o of cancelled) bump(why, (o.cancel_reason ?? '').startsWith('r:') ? o.cancel_reason!.slice(2) : 'other')
  const disc = live.filter((o) => o.discount?.amount)
  const by = new Map<string, Row[]>()
  for (const o of live.filter((x) => x.fulfil === 'delivery' && ['delivered', 'onway'].includes(x.status))) by.set(o.courier ?? '', [...(by.get(o.courier ?? '') ?? []), o])
  const companies = [...by].map(([c, os]): [string, number, number, number] => {
    const share = drivers.find((x) => (x.name || x.phone) === c)?.share
    const col = os.reduce((n, o) => n + o.total, 0)
    return [c, os.length, col, col - os.reduce((n, o) => n + shareOf(o, share), 0)]
  }).sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1) || b[1] - a[1])
  const seen = new Map<string, number>()
  for (const o of sold) if (phoneOf(o)) bump(seen, phoneOf(o))
  // the times of each stage; over 3 hours is staff tapping late, not real
  const gap = (o: Row, a: string, b: string) => { const h = o.history ?? []; const x = h.find((s) => s.stage === a)?.at; const y = h.find((s) => s.stage === b)?.at; return x && y && y > x && y - x < 3 * 3600e3 ? (y - x) / 60000 : null }
  const waits = live.map((o) => gap(o, 'received', 'preparing')).filter((x): x is number => x !== null)
  const preps = live.map((o) => gap(o, 'preparing', 'done')).filter((x): x is number => x !== null)
  // the Saturday to Friday weeks of the month
  const weeks: Figures['weeks'] = []
  if (kind === 'monthly') {
    let a = Math.max(from, LIVE + IRAQ - ((LIVE + IRAQ) % DAY))
    while (a < end) {
      const b = Math.min(end, a + ((6 - new Date(a).getUTCDay() + 7) % 7 || 7) * DAY) // up to the next Saturday
      const inWeek = (o: Row) => dayOf(o) >= iso(a) && dayOf(o) < iso(b)
      const s = sold.filter(inWeek)
      weeks.push([b - a === DAY ? short(a) : `${short(a)} to ${short(b - DAY)}`, s.length, s.reduce((n, o) => n + o.total, 0), cancelled.filter(inWeek).length])
      a = b
    }
  }
  const dayCount = (end - from) / DAY
  const beforeDays = Math.round((from - Math.max(beforeFrom, Math.floor((LIVE + IRAQ) / DAY) * DAY)) / DAY)
  const earlierSold = earlier.filter((o) => o.status !== 'cancelled' && !o.replenish)
  return {
    kind, branch: BRANCH[branch] ?? branch, period, phone, made,
    footer: `Mars CoffeeHouse · ${BRANCH[branch] ?? branch} · ${kind === 'weekly' ? 'Weekly' : 'Monthly'} report · ${period}`,
    sold: sold.length, revenue, delivery: sold.filter((o) => o.fulfil === 'delivery').length, pickup: sold.filter((o) => o.fulfil !== 'delivery').length,
    combos: { n: combos.length, rev: combos.reduce((n, o) => n + o.total, 0) },
    days, hours: [...hours].map(([h, n]): [number, number] => [Number(h), n]).sort((a, b) => a[0] - b[0]),
    top: [...items].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10),
    low: [...items].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).slice(0, 5),
    weeks, cancel: { n: cancelled.length, lost: cancelled.reduce((n, o) => n + o.total, 0) },
    reasons: [...why].sort((a, b) => b[1] - a[1]), gifts: live.filter((o) => o.replenish).length,
    disc: { n: disc.length, amt: disc.reduce((n, o) => n + (o.discount!.amount ?? 0), 0) }, companies,
    customers: { all: seen.size, twice: [...seen.values()].filter((n) => n > 1).length },
    wait: median(waits), prep: median(preps), over10: waits.filter((w) => w > 10).length, timed: waits.length,
    compare: compare(sold, earlierSold, beforeLabel, dayCount, beforeDays, kind),
  }
}

type Built = { f: Figures; pdf: Uint8Array; file: string; from: number }
/** the report of one branch for the period that ends the day before `given` (Iraq dates), as period-report builds it */
async function build(db: SupabaseClient, kind: 'weekly' | 'monthly', given: number, branch: string, fonts: [Uint8Array, Uint8Array], cfgs: { branch: string; settings: unknown }[]): Promise<Built | { error: string }> {
  let from: number, end: number, beforeFrom: number, period: string, beforeLabel: string
  if (kind === 'weekly') {
    end = given; from = end - 7 * DAY; beforeFrom = from - 7 * DAY
    period = `${short(from)} to ${short(end - DAY, true)}`; beforeLabel = 'the week before'
  } else {
    const e = new Date(given)
    end = Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), 1); from = Date.UTC(e.getUTCFullYear(), e.getUTCMonth() - 1, 1); beforeFrom = Date.UTC(e.getUTCFullYear(), e.getUTCMonth() - 2, 1)
    period = new Date(from).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); beforeLabel = 'the month before'
  }
  const made = new Date(Date.now() + IRAQ).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })
  const rows: Row[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await db.from('orders')
      .select('status,fulfil,total,items,created_at,customer_name,customer_phone,delivery_phone,note,cancel_reason,history,courier,replenish,discount,offer')
      .eq('branch', branch).gte('created_at', new Date(beforeFrom - IRAQ - 2 * DAY).toISOString()).lt('created_at', new Date(end - IRAQ).toISOString()).order('created_at').range(page * 1000, page * 1000 + 999)
    if (error) return { error: error.message }
    rows.push(...((data ?? []) as Row[]))
    if ((data ?? []).length < 1000) break
  }
  const settings = ((cfgs ?? []).find((c) => c.branch === branch)?.settings ?? {}) as { drivers?: Driver[]; phone?: string }
  const f = figures(kind, branch, rows, from, end, beforeFrom, period, beforeLabel, settings.drivers ?? [], settings.phone ?? '', made)
  f.stock = kind === 'weekly' ? await stockOut(db, branch, from, end) : null // the weekly report lists what was switched out of stock
  // and its added sections, worked out by the database (report_extras); a failure leaves them out, the report still goes
  f.extra = kind === 'weekly' ? ((await db.rpc('report_extras', { p_branch: branch, p_from: new Date(from - IRAQ).toISOString(), p_to: new Date(end - IRAQ).toISOString() })).data ?? null) : null
  const pdf = await buildReport(f, fonts)
  return { f, pdf, from, file: `Mars ${kind} report ${BRANCH[branch]} ${kind === 'monthly' ? period : iso(from)}.pdf` }
}
const fontsOnce = () => Promise.all(['Regular', 'Bold'].map(async (w) => new Uint8Array(await (await fetch(`${FONT}${w}.ttf`)).arrayBuffer()))) as Promise<[Uint8Array, Uint8Array]>
const DAYRX = /^\d{4}-\d{2}-\d{2}$/
const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
const originOk = (o: string | null) => !allowed.length || (o !== null && allowed.includes(o))
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && originOk(o) ? o : allowed[0] ?? '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
  vary: 'origin',
})
const base64 = (b: Uint8Array) => { let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(t) }

/** a manager in the staff dashboard: one branch's report, returned as the file (nothing stored) */
async function byStaff(req: Request, db: SupabaseClient) {
  const origin = req.headers.get('origin')
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(origin), 'content-type': 'application/json' } })
  if (!originOk(origin)) return json(403, { ok: false, reason: 'origin' })
  const auth = req.headers.get('authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return json(401, { ok: false, reason: 'not_signed_in' })
  let body: { kind?: string; end?: string; branch?: string }
  try { body = await req.json() } catch { return json(400, { ok: false, reason: 'bad_request' }) }
  const { kind = '', end = '', branch = '' } = body
  if ((kind !== 'weekly' && kind !== 'monthly') || !DAYRX.test(end) || !BRANCH[branch]) return json(400, { ok: false, reason: 'bad_request' })
  // who is asking, read as the caller: a manager of that branch, or the owner (a manager with no branch)
  const apikey = Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || ''
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, apikey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } })
  const { data: u } = await sb.auth.getUser()
  if (!u?.user || u.user.is_anonymous) return json(403, { ok: false, reason: 'not_staff' })
  // a manager of that branch (or the owner), or a role the branch's manager gave the reports right (owner, 2026-12-13)
  const { data: may } = await sb.rpc('staff_may', { p_branch: branch, p_right: 'reports' })
  if (may !== true) return json(403, { ok: false, reason: 'not_manager' })
  const { data: cfgs } = await db.from('branch_config').select('branch,settings')
  const b = await build(db, kind, Date.parse(end + 'T00:00:00Z'), branch, await fontsOnce(), (cfgs ?? []) as { branch: string; settings: unknown }[])
  if ('error' in b) return json(200, { ok: false, reason: 'read' })
  return json(200, { ok: true, file: b.file, orders: b.f.sold, pdf: base64(b.pdf) })
}

Deno.serve(async (req) => {
  const db: SupabaseClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req.headers.get('origin')) })
  if (req.method === 'POST') return await byStaff(req, db)
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body, null, 1), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })
  const url = new URL(req.url)
  const { data: owner } = await db.rpc('daily_report_config', { p_key: req.headers.get('x-report-key') ?? '' })
  if (!owner) return json(403, { ok: false })
  const kind = url.searchParams.get('kind')
  if (kind !== 'weekly' && kind !== 'monthly') return json(400, { ok: false, reason: 'kind' })
  const asked = url.searchParams.get('end')
  const nowIraq = new Date(Date.now() + IRAQ)
  const today = Date.UTC(nowIraq.getUTCFullYear(), nowIraq.getUTCMonth(), nowIraq.getUTCDate())
  const given = asked && DAYRX.test(asked) ? Date.parse(asked + 'T00:00:00Z') : today
  const fonts = await fontsOnce()
  const { data: cfgs } = await db.from('branch_config').select('branch,settings')
  const out: unknown[] = []
  for (const branch of ['erbil', 'kirkuk']) {
    const b = await build(db, kind, given, branch, fonts, (cfgs ?? []) as { branch: string; settings: unknown }[])
    if ('error' in b) { out.push({ branch, error: b.error }); continue }
    const path = `${kind}/Mars ${kind} report ${BRANCH[branch]} ${iso(b.from)}.pdf`
    const up = await db.storage.from('reports').upload(path, b.pdf, { contentType: 'application/pdf', upsert: true })
    if (up.error) { out.push({ branch, error: up.error.message }); continue }
    const signed = await db.storage.from('reports').createSignedUrl(path, 600, { download: true })
    out.push({ branch, period: b.f.period, orders: b.f.sold, revenue: b.f.revenue, path, url: signed.data?.signedUrl ?? null, error: signed.error?.message })
  }
  return json(200, { ok: true, kind, out })
})
