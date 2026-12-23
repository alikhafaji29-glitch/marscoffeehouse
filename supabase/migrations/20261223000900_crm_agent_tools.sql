-- What the customers report's AI analyst may look up (owner, 2026-12-23: "i want the scheduled tasks to be agentic").
-- Two read-only functions for the edge function crm-report (supabase/functions/crm-report/agent.ts), beside
-- public.crm_report. Same rules as there: a sale is an order not cancelled and not a free gift, a pre-order counts at
-- the time it is for, test orders are left out, a customer is a phone number's last 10 digits.

-- what was sold at a branch between two moments: by day, by hour, by item, by type, and the cancelled orders
create or replace function public.crm_breakdown(p_branch text, p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
with o as (select x.status, x.total, x.items, x.fulfil, x.cancel_reason, x.replenish,
        right(regexp_replace(coalesce(nullif(x.delivery_phone, ''), x.customer_phone, ''), '\D', '', 'g'), 10) ph,
        coalesce(case when (x.offer->>'pre') = 'true' and x.offer ? 'wantAt' then to_timestamp((x.offer->>'wantAt')::bigint / 1000.0) end, x.created_at) at
      from public.orders x where x.branch = p_branch and x.created_at >= '2026-10-22T23:52Z'
        and not (coalesce(x.customer_name, '') ~* 'test' or coalesce(x.note, '') ~* 'test' or coalesce(x.cancel_reason, '') ~* 'test')),
w as (select * from o where at >= p_from and at < p_to),
s as (select * from w where status <> 'cancelled' and replenish is null and length(ph) = 10),
ln as (select regexp_replace(split_part(regexp_replace(l, '\s*×\d+\s*$', ''), ' · ', 1), '\s*\([^)]*\)\s*$', '') item,
         coalesce((regexp_match(l, '×(\d+)\s*$'))[1]::int, 1) q from s, unnest(s.items) l)
select jsonb_build_object(
 'days', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'orders', n, 'revenue', rev, 'customers', c, 'cancelled', x) order by d) from (
     select to_char(w.at at time zone 'Asia/Baghdad', 'YYYY-MM-DD Dy') d,
       count(*) filter (where w.status <> 'cancelled' and w.replenish is null and length(w.ph) = 10) n,
       coalesce(sum(w.total) filter (where w.status <> 'cancelled' and w.replenish is null and length(w.ph) = 10), 0) rev,
       count(distinct w.ph) filter (where w.status <> 'cancelled' and w.replenish is null and length(w.ph) = 10) c,
       count(*) filter (where w.status = 'cancelled') x
     from w group by 1) y), '[]'::jsonb),
 'orders_by_hour', coalesce((select jsonb_object_agg(lpad(h::text, 2, '0'), n) from (
     select extract(hour from s.at at time zone 'Asia/Baghdad')::int h, count(*) n from s group by 1) y), '{}'::jsonb),
 'top_items', coalesce((select jsonb_agg(jsonb_build_array(item, n) order by n desc, item) from (
     select item, sum(q) n from ln group by 1 order by 2 desc, 1 limit 25) y), '[]'::jsonb),
 'by_type', coalesce((select jsonb_object_agg(coalesce(fulfil, '-'), n) from (select s.fulfil, count(*) n from s group by 1) y), '{}'::jsonb),
 'cancelled', jsonb_build_object('all', (select count(*) from w where status = 'cancelled'),
   'reasons', coalesce((select jsonb_agg(jsonb_build_array(r, n) order by n desc, r) from (
     select left(coalesce(nullif(btrim(w.cancel_reason), ''), 'no reason written'), 80) r, count(*) n from w where w.status = 'cancelled' group by 1 order by 2 desc, 1 limit 8) y), '[]'::jsonb))
)
$$;
revoke all on function public.crm_breakdown(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.crm_breakdown(text, timestamptz, timestamptz) to service_role;

-- one customer's history up to a moment, across both branches: the name and the number are not returned
create or replace function public.crm_customer(p_phone text, p_to timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
with o as (select x.uid, x.branch, x.status, x.total, x.items, x.fulfil, x.cancel_reason, x.replenish,
        coalesce(case when (x.offer->>'pre') = 'true' and x.offer ? 'wantAt' then to_timestamp((x.offer->>'wantAt')::bigint / 1000.0) end, x.created_at) at
      from public.orders x
      where length(regexp_replace(p_phone, '\D', '', 'g')) >= 10
        and right(regexp_replace(coalesce(nullif(x.delivery_phone, ''), x.customer_phone, ''), '\D', '', 'g'), 10) = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
        and x.created_at >= '2026-10-22T23:52Z'
        and not (coalesce(x.customer_name, '') ~* 'test' or coalesce(x.note, '') ~* 'test' or coalesce(x.cancel_reason, '') ~* 'test')),
u as (select * from o where at < p_to),
s as (select * from u where status <> 'cancelled' and replenish is null)
select jsonb_build_object(
 'sold', (select jsonb_build_object('orders', count(*), 'spent', coalesce(sum(total), 0),
   'first', to_char(min(at) at time zone 'Asia/Baghdad', 'YYYY-MM-DD'), 'last', to_char(max(at) at time zone 'Asia/Baghdad', 'YYYY-MM-DD')) from s),
 'cancelled_orders', (select count(*) from u where status = 'cancelled'),
 'last_orders', coalesce((select jsonb_agg(jsonb_build_object('at', to_char(y.at at time zone 'Asia/Baghdad', 'YYYY-MM-DD Dy HH24:MI'), 'branch', y.branch,
     'status', y.status, 'type', y.fulfil, 'total', y.total, 'free_gift', y.replenish is not null, 'items', to_jsonb(y.items),
     'cancel_reason', nullif(left(coalesce(y.cancel_reason, ''), 120), '')) order by y.at desc)
   from (select * from u order by at desc limit 20) y), '[]'::jsonb),
 'ratings_and_comments', coalesce((select jsonb_agg(jsonb_build_object('day', to_char(f.created_at at time zone 'Asia/Baghdad', 'YYYY-MM-DD'), 'kind', f.kind,
     'stars', f.rating, 'words', nullif(left(coalesce(f.comment, ''), 300), '')) order by f.created_at desc)
   from public.order_feedback f join u on u.uid = f.order_uid where f.created_at < p_to), '[]'::jsonb)
)
$$;
revoke all on function public.crm_customer(text, timestamptz) from public, anon, authenticated;
grant execute on function public.crm_customer(text, timestamptz) to service_role;
