-- The customers (CRM) report's figures, for the daily and weekly customers PDFs sent to the owner (owner, 2026-12-23:
-- "a schuduled daily and weekly tasks to monitor the CRM": new and returning customers, customers going quiet, top
-- customers, complaints and ratings; as separate WhatsApp PDFs). Read by the edge function crm-report only.
-- A customer is a phone number (its last 10 digits), as in customer_report and report_extras; orders are counted when
-- sold (not cancelled, not a free gift), a pre-order at the time it is for; test orders are left out.
-- A regular = 3 or more orders ever. Quiet = a regular with no order for 14 days (the same rule as the weekly report).
-- p_prev_from: where the period compared with begins (the daily report passes the same weekday a week before);
-- default: the period just before.
create or replace function public.crm_report(p_branch text, p_from timestamptz, p_to timestamptz, p_prev_from timestamptz default null)
returns jsonb language sql stable security definer set search_path = '' as $$
with p as (select p_branch b, p_from a, p_to z, coalesce(p_prev_from, p_from - (p_to - p_from)) pa, coalesce(p_prev_from, p_from - (p_to - p_from)) + (p_to - p_from) pz),
o as (select x.uid, x.code, x.status, x.total, x.items, x.customer_name, x.replenish,
        right(regexp_replace(coalesce(nullif(x.delivery_phone, ''), x.customer_phone, ''), '\D', '', 'g'), 10) ph,
        coalesce(case when (x.offer->>'pre') = 'true' and x.offer ? 'wantAt' then to_timestamp((x.offer->>'wantAt')::bigint / 1000.0) end, x.created_at) at
      from public.orders x, p where x.branch = p.b and x.created_at >= '2026-10-22T23:52Z'
        and not (coalesce(x.customer_name, '') ~* 'test' or coalesce(x.note, '') ~* 'test' or coalesce(x.cancel_reason, '') ~* 'test')),
-- every sale up to the end of the period
s as (select o.* from o, p where o.status <> 'cancelled' and o.replenish is null and length(o.ph) = 10 and o.at < p.z),
cur as (select s.* from s, p where s.at >= p.a),
cust as (select ph, min(at) first_at, max(at) last_at, count(*) n, sum(total) spent,
           (array_agg(customer_name order by at desc) filter (where coalesce(customer_name, '') <> ''))[1] nm from s group by 1),
ln as (select s.ph, regexp_replace(split_part(regexp_replace(l, '\s*×\d+\s*$', ''), ' · ', 1), '\s*\([^)]*\)\s*$', '') item,
         coalesce((regexp_match(l, '×(\d+)\s*$'))[1]::int, 1) q from s, unnest(s.items) l),
fav as (select distinct on (ph) ph, item from (select ph, item, sum(q) n from ln group by 1, 2) y order by ph, n desc, item),
who as (select cust.ph, cust.nm, cust.n ever, cust.spent ever_spent, cust.first_at, cust.last_at, fav.item fav from cust left join fav using (ph)),
wc as (select ph, count(*) n, sum(total) spent, min(at) f from cur group by 1),
bf as (select s.ph, max(s.at) last_before from s, p where s.at < p.a group by 1),
pv as (select s.ph from s, p where s.at >= p.pa and s.at < p.pz group by 1),
fb as (select f.kind, f.rating, f.comment, x.code, x.customer_name nm, coalesce(nullif(x.delivery_phone, ''), x.customer_phone) phone
       from public.order_feedback f left join public.orders x on x.uid = f.order_uid, p where f.branch = p.b and f.created_at >= p.a and f.created_at < p.z)
select jsonb_build_object(
 'customers', jsonb_build_object('all', (select count(*) from wc), 'orders', (select count(*) from cur), 'revenue', (select coalesce(sum(total), 0) from cur),
   'new', (select count(*) from wc join who using (ph), p where who.first_at >= p.a), 'newRev', (select coalesce(sum(wc.spent), 0) from wc join who using (ph), p where who.first_at >= p.a),
   'back', (select count(*) from wc join who using (ph), p where who.first_at < p.a), 'backRev', (select coalesce(sum(wc.spent), 0) from wc join who using (ph), p where who.first_at < p.a),
   'prev', jsonb_build_object('all', (select count(*) from pv), 'new', (select count(*) from pv join who using (ph), p where who.first_at >= p.pa),
     'back', (select count(*) from pv join who using (ph), p where who.first_at < p.pa))),
 -- each person: name, phone, orders, spent, favourite item, one more thing (see each list)
 'newList', coalesce((select jsonb_agg(jsonb_build_array(nm, '0' || ph, n, spent, fav, null) order by spent desc, ph)
   from (select who.nm, wc.ph, wc.n, wc.spent, who.fav from wc join who using (ph), p where who.first_at >= p.a order by wc.spent desc, wc.ph limit 40) x), '[]'::jsonb),
 -- the last thing: orders ever
 'top', coalesce((select jsonb_agg(jsonb_build_array(nm, '0' || ph, n, spent, fav, ever::text) order by spent desc, ph)
   from (select who.nm, wc.ph, wc.n, wc.spent, who.fav, who.ever from wc join who using (ph) order by wc.spent desc, wc.ph limit 15) x), '[]'::jsonb),
 -- came back after 14 days or more away; the last thing: days away
 'wonAll', (select count(*) from wc join bf using (ph) where bf.last_before < wc.f - interval '14 days'),
 'won', coalesce((select jsonb_agg(jsonb_build_array(nm, '0' || ph, n, spent, fav, away::text) order by spent desc, ph)
   from (select who.nm, wc.ph, wc.n, wc.spent, who.fav, floor(extract(epoch from wc.f - bf.last_before) / 86400)::int away
         from wc join bf using (ph) join who using (ph) where bf.last_before < wc.f - interval '14 days' order by wc.spent desc, wc.ph limit 25) x), '[]'::jsonb),
 -- quiet lists: orders and spent are of all time; the last thing: the day of the last order
 'quiet', jsonb_build_object('regulars', (select count(*) from who where ever >= 3),
   'all', (select count(*) from who, p where who.ever >= 3 and who.last_at < p.z - interval '14 days'),
   'newlyAll', (select count(*) from who, p where who.ever >= 3 and who.last_at >= p.a - interval '14 days' and who.last_at < p.z - interval '14 days'),
   'newly', coalesce((select jsonb_agg(jsonb_build_array(nm, '0' || ph, ever, ever_spent, fav, to_char(last_at at time zone 'Asia/Baghdad', 'DD Mon')) order by ever_spent desc, ph)
     from (select who.* from who, p where who.ever >= 3 and who.last_at >= p.a - interval '14 days' and who.last_at < p.z - interval '14 days' order by who.ever_spent desc, who.ph limit 40) x), '[]'::jsonb),
   'list', coalesce((select jsonb_agg(jsonb_build_array(nm, '0' || ph, ever, ever_spent, fav, to_char(last_at at time zone 'Asia/Baghdad', 'DD Mon')) order by ever_spent desc, ph)
     from (select who.* from who, p where who.ever >= 3 and who.last_at < p.z - interval '14 days' and who.last_at >= p.z - interval '60 days' order by who.ever_spent desc, who.ph limit 30) x), '[]'::jsonb)),
 'ratings', jsonb_build_object('asked', (select count(*) from fb where kind = 'received'), 'rated', (select count(rating) from fb), 'avg', (select round(avg(rating), 2) from fb),
   'low', (select count(*) from fb where rating <= 3),
   'dist', (select jsonb_agg(jsonb_build_array(r, (select count(*) from fb where rating = r)) order by r desc) from generate_series(1, 5) r)),
 -- every low rating (3 stars or under) and every written comment: order, kind, stars, words, name, phone
 'comments', coalesce((select jsonb_agg(jsonb_build_array(code, kind, rating, left(coalesce(comment, ''), 300), nm, phone) order by rating nulls first, code)
   from (select * from fb where rating <= 3 or (comment is not null and btrim(comment) <> '') order by rating nulls first, code limit 30) x), '[]'::jsonb)
)
$$;
revoke all on function public.crm_report(text, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.crm_report(text, timestamptz, timestamptz, timestamptz) to service_role;
