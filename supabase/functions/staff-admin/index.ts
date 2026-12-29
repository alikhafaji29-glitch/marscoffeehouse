// Mars CoffeeHouse — a manager adds a staff login from the dashboard (Tools, Staff accounts; owner, 2026-12-30).
// Until now a login was made by hand in Supabase (Authentication, Users) and then given a row in public.staff.
//
// Who may call: a signed-in manager only, checked here with the caller's own session (deployed with verify_jwt off,
// like biz and sufyan). A branch's manager works on their own branch; a manager with no branch (the owner) on any,
// and only they can make another manager with no branch.
//
// body { action }:
//   list  { branch }                                  the staff of a branch: name, email, role
//   add   { branch, name, email, password, role }     makes the login (confirmed at once) and its staff row together;
//                                                      if the row cannot be written the login is removed again
//   remove { branch, id }                              deletes a login of that branch for good (owner, 2026-12-30):
//                                                      it is signed out everywhere and can never sign in again. Never
//                                                      the caller's own. Orders it placed as a customer are kept,
//                                                      marked as a deleted account's (an order must have an owner).
// The password goes straight to the sign-in service: it is never stored, logged or sent back.
import { createClient } from 'npm:@supabase/supabase-js@2'

const ROLES = ['barista', 'supervisor', 'coordinator', 'manager']
const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
const originOk = (o: string | null) => !allowed.length || (o !== null && allowed.includes(o))
const cors = (o: string | null) => ({
  'access-control-allow-origin': o && originOk(o) ? o : allowed[0] ?? '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
  vary: 'origin',
})

Deno.serve(async (req) => {
  const origin = req.headers.get('origin')
  const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...cors(origin) } })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) })
  if (req.method !== 'POST') return json(405, { ok: false, reason: 'post_only' })
  if (!originOk(origin)) return json(403, { ok: false, reason: 'origin' })

  const auth = req.headers.get('authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return json(401, { ok: false, reason: 'not_signed_in' })
  let body: { action?: string; id?: string; branch?: string | null; name?: string; email?: string; password?: string; role?: string }
  try { body = await req.json() } catch { return json(400, { ok: false, reason: 'bad_request' }) }

  // who is asking, read as the caller so the database's row rules apply
  const apikey = Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || ''
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, apikey, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: u } = await sb.auth.getUser()
  if (!u?.user || u.user.is_anonymous) return json(403, { ok: false, reason: 'not_manager' })
  const { data: me } = await sb.from('staff').select('branch,role').eq('user_id', u.user.id).maybeSingle()
  if (!me || me.role !== 'manager') return json(403, { ok: false, reason: 'not_manager' })

  // the branch worked on: a branch's manager only their own; no branch at all = every branch, the owner's to give
  const branch = typeof body.branch === 'string' && /^[a-z0-9-]{1,40}$/.test(body.branch) ? body.branch : null
  if (me.branch && branch !== me.branch) return json(403, { ok: false, reason: 'other_branch' })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })

  if (body.action === 'list') {
    const q = admin.from('staff').select('user_id,name,role,branch,created_at').order('created_at')
    const { data: rows, error } = await (branch ? q.eq('branch', branch) : q.is('branch', null))
    if (error) return json(200, { ok: false, reason: 'failed' })
    const { data: all } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
    const mail = new Map((all?.users ?? []).map((x) => [x.id, x.email ?? '']))
    return json(200, { ok: true, staff: (rows ?? []).map((r) => ({ id: r.user_id, name: r.name ?? '', role: r.role, email: mail.get(r.user_id) ?? '', me: r.user_id === u.user!.id })) })
  }

  if (body.action === 'remove') {
    const id = typeof body.id === 'string' && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id.toLowerCase() : ''
    if (!id) return json(400, { ok: false, reason: 'bad_request' })
    if (id === u.user.id) return json(200, { ok: false, reason: 'self' })
    // only a login that is staff of the branch asked for: never a customer's, never another branch's
    const { data: target } = await admin.from('staff').select('user_id,branch,role').eq('user_id', id).maybeSingle()
    if (!target || (target.branch ?? null) !== branch) return json(200, { ok: false, reason: 'not_found' })
    // deleting a login deletes the orders it placed as a customer, so they are handed to a label first
    const label = `deleted-account:${id}`
    const { error: e1 } = await admin.from('orders').update({ customer_id: null, clerk_id: label }).eq('customer_id', id).is('clerk_id', null)
    const { error: e2 } = e1 ? { error: e1 } : await admin.from('orders').update({ customer_id: null }).eq('customer_id', id)
    if (e1 || e2) { console.warn('[staff-admin] orders not kept:', (e1 ?? e2)?.code); return json(200, { ok: false, reason: 'failed' }) }
    const { error: delErr } = await admin.auth.admin.deleteUser(id)
    if (delErr) { console.warn('[staff-admin] login not deleted:', delErr.status, delErr.code); return json(200, { ok: false, reason: 'failed' }) }
    console.log(`[staff-admin] ${target.role} ${id} of ${branch ?? 'all branches'} deleted by ${u.user.id}`)
    return json(200, { ok: true })
  }

  if (body.action !== 'add') return json(400, { ok: false, reason: 'bad_request' })
  const name = (body.name ?? '').trim().slice(0, 80)
  const email = (body.email ?? '').trim().toLowerCase()
  const password = body.password ?? ''
  const role = body.role ?? ''
  if (!name) return json(200, { ok: false, reason: 'name' })
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(200, { ok: false, reason: 'email' })
  if (password.length < 8 || password.length > 72) return json(200, { ok: false, reason: 'password' })
  if (!ROLES.includes(role)) return json(200, { ok: false, reason: 'role' })
  if (!branch && role !== 'manager') return json(200, { ok: false, reason: 'branch' }) // a barista or supervisor belongs to a branch
  if (branch) {
    const { data: b } = await admin.from('branches').select('id').eq('id', branch).maybeSingle()
    if (!b) return json(200, { ok: false, reason: 'branch' })
  }

  const { data: made, error: makeErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (makeErr || !made?.user) {
    const text = (makeErr?.message ?? '').toLowerCase()
    const reason = text.includes('already') || text.includes('registered') || text.includes('exists') ? 'exists' : text.includes('password') ? 'password' : 'failed'
    if (reason === 'failed') console.warn('[staff-admin] login not made:', makeErr?.status, makeErr?.code)
    return json(200, { ok: false, reason })
  }
  const { error: rowErr } = await admin.from('staff').insert({ user_id: made.user.id, branch, name, role })
  if (rowErr) {
    // no half-made account: a login with no staff row could sign in as a customer and confuse everyone
    await admin.auth.admin.deleteUser(made.user.id)
    console.warn('[staff-admin] staff row refused:', rowErr.code)
    return json(200, { ok: false, reason: 'failed' })
  }
  console.log(`[staff-admin] ${role} added to ${branch ?? 'all branches'} by ${u.user.id}`)
  return json(200, { ok: true, staff: { id: made.user.id, name, role, email, me: false } })
})
