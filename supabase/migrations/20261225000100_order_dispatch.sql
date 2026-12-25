-- Sufyan Delivery for Kirkuk (owner, 2026-12-25): each order keeps what the delivery company's system says about it.
-- orders.dispatch = { by: 'sufyan', id, status, status_ar, captain: { name, phone }, fee, area, test, at, error }.
-- Only the server writes it (the sufyan and sufyan-webhook functions, with the service role): a customer's or a staff
-- session cannot set or change it, the same rule as orders.wa.
alter table public.orders add column if not exists dispatch jsonb;

create or replace function public.orders_dispatch_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.dispatch := null;
    elsif new.dispatch is distinct from old.dispatch then
      new.dispatch := old.dispatch;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.orders_dispatch_guard() from public, anon, authenticated;

create or replace trigger orders_dispatch_guard before insert or update on public.orders
  for each row execute function public.orders_dispatch_guard();

-- The realtime publication carries every column of orders, so the dashboard hears this one live with no change there.
