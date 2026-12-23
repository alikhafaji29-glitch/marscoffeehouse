// Mars CoffeeHouse — the owner's customers (CRM) reports, daily and weekly (owner, 2026-12-23: "a schuduled daily and
// weekly tasks to monitor the CRM": new and returning customers, customers going quiet, top customers, complaints and
// ratings; as separate WhatsApp PDFs). One PDF per branch, sent to the owner's number with the approved template
// mars_period_report ("Your {{1}} account report for {{2}}. Orders: {{3}}. Revenue: {{4}} IQD. …"), {{1}} = "daily
// customers" / "weekly customers", so no new template was needed.
// Called by pg_cron with ?kind=daily or ?kind=weekly and the header x-report-key (the same vault key as the other
// reports; the database gives the owner's number). daily = the day that just ended (Iraq time), compared with the same
// weekday a week before; weekly = the 7 days that just ended (Saturday to Friday), compared with the week before.
// ?end=YYYY-MM-DD is the day after the period (default: today in Iraq). ?dry=1 builds the PDFs and returns the figures
// without sending. ?preview=1 sends nothing either: the PDFs go to the private storage bucket `reports` and the answer
// gives a 10-minute download link for each. ?to=07… sends to that number instead of the owner's (tests).
// The figures are worked out by the database (public.crm_report); test orders are left out there.
// ?agent=1 (owner, 2026-12-23: "i want the scheduled tasks to be agentic"): before the PDFs are drawn, the AI analyst
// (agent.ts) looks through each branch's figures and orders and writes the first page, "What stands out" and "What to
// do". Both branches are worked on at the same time. If it fails for any reason the report goes out with its tables only.
// The analyst is called only when something needs a look (owner's side, 2026-12-24: "make the ai tasks only when
// something is odd or required to look at"): see odd() below. Otherwise the PDF says nothing unusual stood out and has
// its tables only, at no AI cost. ?agent=always calls it whatever the figures say (previews).
// ?kind=evening (owner's side, 2026-12-23: "add new task to see evening orders, that will be sent on 1:00 am next day"):
// the 8 hours up to now, so sent at 1:00 am it covers 5:00 pm to 1:00 am, the hours the daily report leaves out;
// compared with the same hours a week before. ?at= stands in for now here too.
import { createClient } from 'npm:@supabase/supabase-js@2'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { buildCrm } from './pdf.ts'
import type { Ai, Crm } from './pdf.ts'
import { brief, Refs } from './agent.ts'
import type { AgentRun } from './agent.ts'

const GRAPH = Deno.env.get('WA_GRAPH_VERSION') ?? 'v23.0'
const IRAQ = 3 * 3600 * 1000
const DAY = 24 * 3600 * 1000
const FONT = 'https://cdn.jsdelivr.net/npm/vazirmatn@33.0.3/fonts/ttf/Vazirmatn-'
const BRANCH: Record<string, string> = { erbil: 'Erbil', kirkuk: 'Kirkuk' }
const TEMPLATE = 'mars_period_report'

/** why the AI analyst should look at this period; empty = nothing unusual. The thresholds were set against 14 days of
 *  both branches' figures (10 to 23 Dec 2026), where they call the analyst on a little under half of the daily runs. */
function odd(kind: string, d: Crm, note: string, cancelled: number): string[] {
  const why: string[] = [], c = d.customers, diff = Math.abs(c.all - c.prev.all)
  if (note.trim()) why.push('a manager left a note on the dashboard')
  if (kind === 'weekly') why.push('it is the weekly report')
  if (d.ratings.low > 0 || d.comments.some((x) => x[1] !== 'cancelled')) why.push('a customer left a low rating or a comment')
  if (diff >= 10 && diff >= 0.4 * Math.max(c.prev.all, 1)) why.push(`customers who ordered went from ${c.prev.all} to ${c.all}`)
  if (d.quiet.newlyAll >= 3 && d.quiet.newlyAll >= 0.04 * d.quiet.regulars) why.push(`${d.quiet.newlyAll} of ${d.quiet.regulars} regulars went quiet`)
  if (cancelled >= 8) why.push(`${cancelled} orders were cancelled`)
  return why
}

const iqd = (n: number) => Math.round(n).toLocaleString('en-US')
const intl = (to: string) => { let n = to.replace(/\D/g, ''); if (n.startsWith('00')) n = n.slice(2); if (n.startsWith('0')) n = '964' + n.slice(1); return n }
const iso = (t: number) => new Date(t).toISOString().slice(0, 10) // of a time already moved to Iraq
const short = (t: number, year = false) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(year && { year: 'numeric' }), timeZone: 'UTC' })

Deno.serve(async (req: Request) => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body, null, 1), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })
  const url = new URL(req.url)
  const db: SupabaseClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: owner } = await db.rpc('daily_report_config', { p_key: req.headers.get('x-report-key') ?? '' })
  if (!owner) return json(403, { ok: false })
  const kind = url.searchParams.get('kind')
  if (kind !== 'daily' && kind !== 'weekly' && kind !== 'evening') return json(400, { ok: false, reason: 'kind' })
  const asked = url.searchParams.get('end')
  const nowIraq = new Date(Date.now() + IRAQ)
  const today = Date.UTC(nowIraq.getUTCFullYear(), nowIraq.getUTCMonth(), nowIraq.getUTCDate())
  const daily = kind === 'daily'
  const eve = kind === 'evening'
  // ?live=1 (the scheduled runs; owner, 2026-12-23: "the daily will check that day's ... sent at 5:00 pm, the weekly ... 5:01 pm
  // friday"): the period ends now. daily = today from 00:00 up to now; weekly = the 7 days up to now. ?at=YYYY-MM-DDTHH:MM
  // (Iraq time) stands in for now, for tests. Without live: whole days, ending at 00:00 of ?end.
  const live = url.searchParams.get('live') === '1'
  const atQ = url.searchParams.get('at')
  const nowMs = atQ && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(atQ) ? Date.parse(atQ + ':00Z') : nowIraq.getTime()
  const end = live || eve ? nowMs : asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? Date.parse(asked + 'T00:00:00Z') : today
  const from = eve ? end - 8 * 3600 * 1000 : live ? (daily ? Math.floor(end / DAY) * DAY : end - 7 * DAY) : end - (daily ? 1 : 7) * DAY
  const prevFrom = from - 7 * DAY // daily: the same weekday a week before; weekly: the week before
  const hm = (t: number) => new Date(t).toISOString().slice(11, 16)
  const period = eve ? `${short(from)} ${hm(from)} to ${short(end, true)} ${hm(end)}` : live ? (daily ? `${short(from, true)}, up to ${hm(end)}` : `${short(from)} ${hm(from)} to ${short(end, true)} ${hm(end)}`) : daily ? short(from, true) : `${short(from)} to ${short(end - DAY, true)}`
  const short2 = eve ? `${short(from)}, ${hm(from)} to ${hm(end)}` : live ? (daily ? `${short(from)}, up to ${hm(end)}` : `${short(from)} to ${short(end)}, ${hm(end)}`) : daily ? short(from) : `${short(from)} to ${short(end - DAY)}`
  const before = eve ? `the same hours a week before (${short(prevFrom)})` : daily ? `the same ${live ? 'hours' : 'day'} a week before (${short(prevFrom)})` : live ? 'the 7 days before' : 'the week before'
  const made = nowIraq.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })
  const dry = url.searchParams.get('dry') === '1'
  const preview = url.searchParams.get('preview') === '1'
  const test = url.searchParams.get('to')
  const to = intl(test && /^[\d+ ]{8,20}$/.test(test) ? test : String(owner))
  const [reg, bold] = await Promise.all(['Regular', 'Bold'].map(async (w) => new Uint8Array(await (await fetch(`${FONT}${w}.ttf`)).arrayBuffer())))
  const { data: cfgs } = await db.from('branch_config').select('branch,settings')
  const out: unknown[] = []
  const at = (t: number) => new Date(t - IRAQ).toISOString()
  const always = url.searchParams.get('agent') === 'always'
  const agent = always || url.searchParams.get('agent') === '1'
  const todayIs = nowIraq.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  // the manager's standing note for the analyst, written on the dashboard's Customers page (table crm_notes)
  const { data: notes } = agent ? await db.from('crm_notes').select('branch,note') : { data: null }
  // the figures of both branches first, then (with ?agent=1) the AI analyst on both at once
  const got = await Promise.all(['erbil', 'kirkuk'].map(async (branch) => {
    const { data, error } = await db.rpc('crm_report', { p_branch: branch, p_from: at(from), p_to: at(end), p_prev_from: at(prevFrom) })
    if (error || !data) return { branch, d: null, error: error?.message ?? 'no figures', run: null as AgentRun | null, ai: null as Ai | null, why: null as string[] | null }
    const d = data as Crm
    if (!agent) return { branch, d, error: null, run: null as AgentRun | null, ai: null as Ai | null, why: null as string[] | null }
    const note = ((notes ?? []) as { branch: string; note: string }[]).find((n) => n.branch === branch)?.note ?? ''
    const { data: sold } = await db.rpc('crm_breakdown', { p_branch: branch, p_from: at(from), p_to: at(end) })
    const why = odd(kind, d, note, Number((sold as { cancelled?: { all?: number } } | null)?.cancelled?.all ?? 0))
    if (!why.length && !always) return { branch, d, error: null, run: null as AgentRun | null, ai: null as Ai | null, why }
    const refs = new Refs()
    const run = await brief(db, refs, { kind, branch, period, before, today: todayIs, from, end, prevFrom, d, note, why })
    const b = run.briefing
    const ai: Ai | null = b && { headline: refs.print(b.headline), findings: b.findings.map((f) => ({ title: refs.print(f.title), detail: refs.print(f.detail) })), actions: b.actions.map((x) => ({ what: refs.print(x.what), why: refs.print(x.why) })), noted: run.noted }
    return { branch, d, error: null, run, ai, why }
  }))
  for (const g of got) {
    const branch = g.branch
    if (!g.d) { out.push({ branch, error: g.error }); continue }
    const d = g.d
    // what the analyst did, for the answer of a test run: never its words about customers (those are in the PDF only)
    const ran = !g.run ? g.why && { ai: { written: false, skipped: 'nothing unusual' } } : { ai: { why: g.why, written: !!g.ai, noted: g.run.noted, ...(g.run.reason && { reason: g.run.reason }), turns: g.run.turns, lookups: g.run.lookups, seconds: g.run.seconds, tokens: g.run.tokens, usd: g.run.usd } }
    const phone = (((cfgs ?? []).find((c) => c.branch === branch)?.settings ?? {}) as { phone?: string }).phone ?? ''
    const pdf = await buildCrm({ kind, branch: BRANCH[branch], period, phone, made, before, d, ai: g.ai, calm: !!g.why && !g.run, footer: `Mars CoffeeHouse · ${BRANCH[branch]} · Customers report, ${kind} · ${period}` }, [reg, bold])
    const sum = { branch, period, customers: d.customers, quiet: { regulars: d.quiet.regulars, all: d.quiet.all, newly: d.quiet.newlyAll }, cameBack: d.wonAll, ratings: d.ratings, comments: d.comments.length }
    const file = `Mars ${kind} customers report ${BRANCH[branch]} ${iso(from)}.pdf`
    if (preview) {
      const path = `customers/${file}`
      const up = await db.storage.from('reports').upload(path, pdf, { contentType: 'application/pdf', upsert: true })
      if (up.error) { out.push({ branch, error: up.error.message }); continue }
      const signed = await db.storage.from('reports').createSignedUrl(path, 600, { download: true })
      out.push({ branch, period, path, url: signed.data?.signedUrl ?? null, error: signed.error?.message, ...ran })
      continue
    }
    if (dry) { out.push({ ...sum, pdf_bytes: pdf.length, ...ran }); continue }
    // a copy of what the owner is sent stays in the private bucket (owner's side, 2026-12-23: "keep a copy from now on");
    // a test send (?to=) keeps none, and a failed save never stops the send
    let kept: string | null = null
    if (!test) { const up = await db.storage.from('reports').upload(`customers/sent/${file}`, pdf, { contentType: 'application/pdf', upsert: true }).catch(() => null); if (up && !up.error) kept = `customers/sent/${file}` }
    out.push({ branch, kept, ...ran, ...(await send(db, branch, to, pdf, file, [`${kind} customers`, `${BRANCH[branch]} · ${short2}`, String(d.customers.orders), iqd(d.customers.revenue)], `${kind} customers`)) })
  }
  return json(200, { ok: true, kind, dry, preview, agent, test: !!test, out })
})

/** upload the PDF to WhatsApp, send it with the template, log it like the other WhatsApp messages */
async function send(db: SupabaseClient, branch: string, n: string, pdf: Uint8Array, filename: string, values: string[], code: string) {
  const token = Deno.env.get('WA_TOKEN')
  const phoneId = Deno.env.get('WA_PHONE_ID')
  if (!token || !phoneId) return { ok: false, reason: 'not_configured' }
  const form = new FormData()
  form.append('messaging_product', 'whatsapp')
  form.append('type', 'application/pdf')
  form.append('file', new Blob([pdf], { type: 'application/pdf' }), filename)
  const up = await fetch(`https://graph.facebook.com/${GRAPH}/${phoneId}/media`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form })
  const media: { id?: string; error?: { message?: string } } = await up.json().catch(() => ({}))
  let res: { messages?: { id: string }[]; error?: { message?: string } } = media
  let ok = false, status = up.status
  if (media.id) {
    const r = await fetch(`https://graph.facebook.com/${GRAPH}/${phoneId}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: n, type: 'template', template: { name: TEMPLATE, language: { code: 'en' }, components: [
        { type: 'header', parameters: [{ type: 'document', document: { id: media.id, filename } }] },
        { type: 'body', parameters: values.map((text) => ({ type: 'text', text })) },
      ] } }),
    })
    res = await r.json().catch(() => ({}))
    status = r.status
    ok = r.ok && !!res.messages?.length
  }
  await db.from('wa_messages').insert({
    wamid: ok ? res.messages![0].id : null, order_code: code, branch, to_number: n, driver: 'owner',
    template: `${TEMPLATE}/en`, status: ok ? 'sent' : 'failed',
    ...(!ok && { error: (res.error?.message ?? `HTTP ${status}`).slice(0, 500), failed_at: new Date().toISOString() }),
  })
  return ok ? { ok: true } : { ok: false, reason: res.error?.message ?? `HTTP ${status}` }
}
