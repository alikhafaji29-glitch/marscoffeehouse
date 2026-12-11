-- Out of stock for a set time (owner, 2026-12-12: "when staff turns an item out of stock, show the options: turn off
-- until i change it, out of stock for today, 1 hour, 4 hours, 8 hours").
-- menu_items.out_until = when the item comes back by itself; null = until staff change it.
alter table public.menu_items add column if not exists out_until timestamptz;
grant select (out_until) on public.menu_items to anon;
grant update (out_until) on public.menu_items to authenticated;

-- the time belongs to one "out of stock": it goes when the item is back, and when staff mark it out again without one
-- (a dashboard page from before this change sends no time)
create or replace function public.menu_items_out_until()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.in_stock then
    new.out_until := null;
  elsif old.in_stock and new.out_until is not distinct from old.out_until then
    new.out_until := null;
  end if;
  return new;
end;
$$;
create or replace trigger menu_items_out_until before update on public.menu_items
  for each row execute function public.menu_items_out_until();

-- every minute: the items whose time has come are in stock again. Only when there is one: menu_items_touched is a
-- statement trigger, so an update of no rows would still tell every customer's page to read the menu again.
create or replace function private.menu_stock_back()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if exists (select 1 from public.menu_items where out_until is not null and out_until <= now() and not in_stock) then
    update public.menu_items set in_stock = true where out_until is not null and out_until <= now() and not in_stock;
  end if;
end;
$$;
revoke all on function private.menu_stock_back() from public, anon, authenticated;
select cron.schedule('mars-stock-back', '* * * * *', 'select private.menu_stock_back()');
