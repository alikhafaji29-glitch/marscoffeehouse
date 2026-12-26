-- How many orders of a branch are waiting to be accepted (status 'received', last 24 hours): a number only, for the
-- branch tills (the Mars POS, a separate system with no website sign-in), so the till that takes online orders can sound
-- an alert (owner, 2026-12-26). No order, name, phone or address leaves the database through it.
create or replace function public.waiting_orders(p_branch text)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.orders o
  where o.branch = p_branch and o.status = 'received' and o.created_at > now() - interval '24 hours'
$$;
revoke all on function public.waiting_orders(text) from public;
grant execute on function public.waiting_orders(text) to anon, authenticated;
