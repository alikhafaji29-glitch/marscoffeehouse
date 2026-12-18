-- The weekly report's added sections (owner, 2026-12-18: customer ratings with the customer's name and phone, sales
-- missed while out of stock, new and returning customers, late orders with their day and time, events and Mars Shop,
-- top customers). Worked out here, in one read, for the report functions (service role only): period-report and
-- report-pdf draw what this returns. p_from / p_to are real moments (the Iraq week's first midnight and the midnight
-- after its last day). Test orders are left out and a pre-order counts at the time it is for, as in the report.
-- "Missed sales" is an estimate: what the item sold in the same hour of the week, averaged over the 4 weeks before.
create or replace function public.report_extras(p_branch text, p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security definer set search_path to '' as $$
with p as (select p_branch b, p_from a, p_to z),
o as (select x.*, right(regexp_replace(coalesce(nullif(x.delivery_phone, ''), x.customer_phone, ''), '\D', '', 'g'), 10) ph,
        coalesce(case when (x.offer->>'pre') = 'true' and x.offer ? 'wantAt' then to_timestamp((x.offer->>'wantAt')::bigint / 1000.0) end, x.created_at) at
      from public.orders x, p where x.branch = p.b and x.created_at >= '2026-10-22T23:52Z'
        and not (coalesce(x.customer_name, '') ~* 'test' or coalesce(x.note, '') ~* 'test' or coalesce(x.cancel_reason, '') ~* 'test')),
wk as (select o.* from o, p where o.at >= p.a and o.at < p.z),
sold as (select * from wk where status <> 'cancelled' and replenish is null),
allsold as (select * from o where status <> 'cancelled' and replenish is null),
ln as (select s.uid, s.at, regexp_replace(split_part(regexp_replace(l, '\s*×\d+\s*$', ''), ' · ', 1), '\s*\([^)]*\)\s*$', '') item, coalesce((regexp_match(l, '×(\d+)\s*$'))[1]::int, 1) q from allsold s, unnest(s.items) l),
wln as (select ln.* from ln, p where ln.at >= p.a and ln.at < p.z),
fb as (select f.kind, f.rating, f.tags, f.comment, x.code, x.customer_name nm, coalesce(nullif(x.delivery_phone, ''), x.customer_phone) phone
       from public.order_feedback f left join public.orders x on x.uid = f.order_uid, p where f.branch = p.b and f.created_at >= p.a and f.created_at < p.z),
sl as (select s.item, s.went, s.at, lead(s.went) over w nw, lead(s.at) over w nat from public.stock_log s, p where s.branch = p.b window w as (partition by s.item order by s.at)),
sp as (select sl.item, greatest(sl.at, p.a) s, least(case when sl.nw = 'on' then sl.nat end, p.z, now()) e from sl, p where sl.went = 'off' and sl.at < p.z),
hrs as (select sp.item, h, extract(epoch from (least(sp.e, h + interval '1 hour') - greatest(sp.s, h))) / 3600.0 w
        from sp, generate_series(date_trunc('hour', sp.s), sp.e, interval '1 hour') h where sp.e > sp.s and least(sp.e, h + interval '1 hour') > greatest(sp.s, h)),
base as (select ln.item, extract(dow from ln.at at time zone 'Asia/Baghdad') d, extract(hour from ln.at at time zone 'Asia/Baghdad') hr, sum(ln.q) / 4.0 per
         from ln, p where ln.at >= p.a - interval '28 days' and ln.at < p.a group by 1, 2, 3),
lost as (select hrs.item, sum(hrs.w) hours_out, sum(hrs.w * coalesce(base.per, 0)) units
         from hrs left join base on base.item = hrs.item and base.d = extract(dow from hrs.h at time zone 'Asia/Baghdad') and base.hr = extract(hour from hrs.h at time zone 'Asia/Baghdad') group by 1),
lostp as (select lost.item, round(lost.hours_out::numeric, 1) hours_out, round(lost.units::numeric, 1) units, (select m.prices[1] from public.menu_items m, p where m.branch = p.b and m.name = lost.item) price from lost),
cust as (select ph, min(at) first_at, max(at) last_at, count(*) n from allsold where length(ph) = 10 group by 1),
wc as (select s.ph, count(*) n, sum(s.total) spent, (array_agg(s.customer_name order by s.at desc))[1] nm from sold s where length(s.ph) = 10 group by 1),
wt as (select w.code, (select (h->>'at')::bigint from jsonb_array_elements(w.history) h where h->>'stage' = 'received' limit 1) r,
              (select (h->>'at')::bigint from jsonb_array_elements(w.history) h where h->>'stage' = 'preparing' limit 1) pr
       from wk w where w.status <> 'cancelled' and jsonb_typeof(w.history) = 'array'),
wv as (select code, (pr - r) / 60000.0 m, to_timestamp(r / 1000.0) at time zone 'Asia/Baghdad' rl, to_timestamp(pr / 1000.0) at time zone 'Asia/Baghdad' pl from wt where pr - r > 0 and pr - r < 180 * 60000),
ev as (select e->'name'->>'en' name, array(select jsonb_array_elements_text(e->'items')) items
       from public.branch_config c, p, jsonb_array_elements(case when jsonb_typeof(c.settings->'events') = 'array' then c.settings->'events' else '[]'::jsonb end) e
       where c.branch = p.b and (e->>'active') = 'true'),
shop as (select w.* from wln w, p where case when jsonb_typeof((select c.settings->'shopItems' from public.branch_config c where c.branch = p.b)) = 'array'
           then w.item in (select jsonb_array_elements_text(c.settings->'shopItems') from public.branch_config c where c.branch = p.b)
           else w.item ~* 'sock|جوارب|گۆرەوی' end)
select jsonb_build_object(
 'ratings', jsonb_build_object('asked', (select count(*) from fb where kind = 'received'), 'rated', (select count(rating) from fb), 'avg', (select round(avg(rating), 2) from fb),
   'dist', (select jsonb_agg(jsonb_build_array(r, (select count(*) from fb where rating = r)) order by r desc) from generate_series(1, 5) r),
   'tags', coalesce((select jsonb_agg(jsonb_build_array(t, n) order by n desc, t) from (select t, count(*) n from fb, unnest(fb.tags) t group by 1 order by 2 desc, 1 limit 10) x), '[]'::jsonb),
   'comments', coalesce((select jsonb_agg(jsonb_build_array(code, kind, rating, left(comment, 300), nm, phone) order by rating nulls first, code) from (select * from fb where comment is not null and btrim(comment) <> '' order by rating nulls first limit 25) x), '[]'::jsonb)),
 'lost', coalesce((select jsonb_agg(jsonb_build_array(item, hours_out, units, price) order by units desc, hours_out desc, item) from lostp), '[]'::jsonb),
 'customers', jsonb_build_object('all', (select count(*) from wc),
   'new', (select count(*) from wc join cust using (ph), p where cust.first_at >= p.a), 'newRev', (select coalesce(sum(wc.spent), 0) from wc join cust using (ph), p where cust.first_at >= p.a),
   'back', (select count(*) from wc join cust using (ph), p where cust.first_at < p.a), 'backRev', (select coalesce(sum(wc.spent), 0) from wc join cust using (ph), p where cust.first_at < p.a),
   'lapsed', (select count(*) from cust, p where cust.n >= 3 and cust.last_at < least(p.z, now()) - interval '14 days'), 'regulars', (select count(*) from cust where n >= 3)),
 'top', coalesce((select jsonb_agg(jsonb_build_array(nm, '0' || ph, n, spent) order by spent desc, ph) from (select * from wc order by spent desc, ph limit 10) x), '[]'::jsonb),
 'lateDays', coalesce((select jsonb_agg(jsonb_build_array(d, n, late, round(med::numeric, 1)) order by d) from (select to_char(rl, 'YYYY-MM-DD') d, count(*) n, count(*) filter (where m > 10) late, percentile_cont(0.5) within group (order by m) med from wv group by 1) x), '[]'::jsonb),
 'lateOrders', coalesce((select jsonb_agg(jsonb_build_array(to_char(rl, 'YYYY-MM-DD'), code, to_char(rl, 'HH24:MI'), to_char(pl, 'HH24:MI'), round(m::numeric)) order by rl) from wv where m > 10), '[]'::jsonb),
 'events', coalesce((select jsonb_agg(jsonb_build_object('name', ev.name, 'units', (select coalesce(sum(q), 0) from wln where wln.item = any(ev.items)), 'orders', (select count(distinct uid) from wln where wln.item = any(ev.items)),
   'items', coalesce((select jsonb_agg(jsonb_build_array(item, u) order by u desc, item) from (select item, sum(q) u from wln where wln.item = any(ev.items) group by 1 order by 2 desc, 1 limit 5) y), '[]'::jsonb))) from ev), '[]'::jsonb),
 'shop', (select jsonb_build_object('units', coalesce(sum(q), 0), 'orders', count(distinct uid), 'items', coalesce((select jsonb_agg(jsonb_build_array(item, u) order by u desc, item) from (select item, sum(q) u from shop group by 1) y), '[]'::jsonb)) from shop)
)
$$;
revoke all on function public.report_extras(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.report_extras(text, timestamptz, timestamptz) to service_role;
