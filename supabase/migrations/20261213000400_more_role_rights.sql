-- More rights a manager can give or take from the branch's supervisors and baristas (owner, 2026-12-13: "add more
-- control to what they can access"; chosen: analytics and customers, reports and deliveries, stock log and WhatsApp log,
-- tools, edit prices, edit menu items, order actions, website settings). Rights, in settings -> 'roles' -> role -> right:
--   stock, prices, menu, events, offers, website, tools, analytics, reports, logs, cancel, discount, gift
-- Not set: stock / events / offers = supervisor yes, barista no (as before); cancel / discount / gift = yes for both
-- (every role could until now); everything else = no. A manager always may. 'roles' itself stays the manager's.
create or replace function private.staff_can(for_branch text, r text)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from public.staff s
    where s.user_id = (select private.my_uuid()) and s.role in ('barista', 'supervisor') and (s.branch is null or s.branch = for_branch)
      and coalesce((select (c.settings -> 'roles' -> s.role ->> r)::boolean from public.branch_config c where c.branch = for_branch),
        case when r in ('stock', 'events', 'offers') then s.role = 'supervisor' when r in ('cancel', 'discount', 'gift') then true else false end));
$$;

create or replace function private.may(for_branch text, r text)
returns boolean language sql stable security definer set search_path to '' as $$
  select (select private.is_manager(for_branch)) or (select private.staff_can(for_branch, r));
$$;
revoke all on function private.may(text, text) from public, anon;
grant execute on function private.may(text, text) to authenticated;

-- for the report function: may the caller do this in the branch?
create or replace function public.staff_may(p_branch text, p_right text)
returns boolean language sql stable security definer set search_path to '' as $$
  select private.may(p_branch, p_right);
$$;
revoke all on function public.staff_may(text, text) from public, anon;
grant execute on function public.staff_may(text, text) to authenticated;

-- the menu
alter policy "supervisors switch their branch's stock" on public.menu_items
  using ((select private.staff_can(branch, 'stock')) or (select private.staff_can(branch, 'prices')) or (select private.staff_can(branch, 'menu')))
  with check ((select private.staff_can(branch, 'stock')) or (select private.staff_can(branch, 'prices')) or (select private.staff_can(branch, 'menu')));
alter policy "staff add to their branch's menu" on public.menu_items with check ((select private.may(branch, 'menu')));
alter policy "staff delete from their branch's menu" on public.menu_items using ((select private.may(branch, 'menu')));
alter policy "staff add categories to their branch" on public.menu_categories with check ((select private.may(branch, 'menu')));
alter policy "staff maintain their branch's categories" on public.menu_categories using ((select private.may(branch, 'menu'))) with check ((select private.may(branch, 'menu')));
alter policy "staff delete their branch's categories" on public.menu_categories using ((select private.may(branch, 'menu')));

create or replace function private.menu_items_supervisor()
returns trigger language plpgsql security definer set search_path to '' as $$
declare n public.menu_items;
begin
  if (select private.is_manager(old.branch)) or (select private.staff_can(old.branch, 'menu'))
     or not exists (select 1 from public.staff s where s.user_id = (select private.my_uuid()) and s.role in ('barista', 'supervisor')) then
    return new;
  end if;
  n := new; new := old; -- a barista or supervisor without the menu right: only what the role may change is kept
  if (select private.staff_can(old.branch, 'stock')) then new.in_stock := n.in_stock; new.out_until := n.out_until; new.hide_out := n.hide_out; end if;
  if (select private.staff_can(old.branch, 'prices')) then new.prices := n.prices; end if;
  return new;
end;
$$;

-- pictures: the menu's with the menu right, an event's with events, a slide's with website
alter policy "staff add their branch's menu photos" on storage.objects
  with check (bucket_id = 'menu' and exists (select 1 from public.branches b where b.id = (storage.foldername(name))[1]) and (select private.may((storage.foldername(name))[1], 'menu')));
alter policy "staff remove their branch's menu photos" on storage.objects using (bucket_id = 'menu' and (select private.may((storage.foldername(name))[1], 'menu')));
alter policy "staff see their branch's menu photos" on storage.objects using (bucket_id = 'menu' and (select private.may((storage.foldername(name))[1], 'menu')));
alter policy "supervisors add event pictures" on storage.objects
  with check (bucket_id = 'menu' and (((storage.filename(name)) like 'season-%' and (select private.staff_can((storage.foldername(name))[1], 'events')))
    or ((storage.filename(name)) like 'slide-%' and (select private.staff_can((storage.foldername(name))[1], 'website')))));
alter policy "managers add their branch's site media" on storage.objects
  with check (bucket_id = 'site' and exists (select 1 from public.branches b where b.id = (storage.foldername(name))[1]) and (select private.may((storage.foldername(name))[1], 'website')));
alter policy "managers remove their branch's site media" on storage.objects using (bucket_id = 'site' and (select private.may((storage.foldername(name))[1], 'website')));
alter policy "managers see their branch's site media" on storage.objects using (bucket_id = 'site' and (select private.may((storage.foldername(name))[1], 'website')));

-- the branch's settings: each right opens its own keys, nothing else
alter policy "supervisors change their branch's events and offers" on public.branch_config
  using ((select private.staff_can(branch, 'events')) or (select private.staff_can(branch, 'offers')) or (select private.staff_can(branch, 'tools')) or (select private.staff_can(branch, 'website')) or (select private.staff_can(branch, 'menu')))
  with check ((select private.staff_can(branch, 'events')) or (select private.staff_can(branch, 'offers')) or (select private.staff_can(branch, 'tools')) or (select private.staff_can(branch, 'website')) or (select private.staff_can(branch, 'menu')));
alter policy "supervisors save their branch's events and offers" on public.branch_config
  with check ((select private.staff_can(branch, 'events')) or (select private.staff_can(branch, 'offers')) or (select private.staff_can(branch, 'tools')) or (select private.staff_can(branch, 'website')) or (select private.staff_can(branch, 'menu')));

create or replace function private.branch_config_supervisor()
returns trigger language plpgsql security definer set search_path to '' as $$
declare keys text[] := '{}'; k text; keep jsonb := '{}'::jsonb;
begin
  if (select private.is_manager(old.branch)) or not exists (select 1 from public.staff s where s.user_id = (select private.my_uuid()) and s.role in ('barista', 'supervisor')) then
    return new;
  end if;
  if (select private.staff_can(old.branch, 'events')) then keys := keys || array['events']; end if;
  if (select private.staff_can(old.branch, 'tools')) then keys := keys || array['paused', 'pauseMsg', 'phone', 'reach', 'whatsapp', 'delivery', 'pickup', 'lead', 'drivers', 'shops']; end if;
  if (select private.staff_can(old.branch, 'website')) then keys := keys || array['fees', 'xmas', 'home', 'shopItems', 'slides', 'texts', 'cotd']; end if;
  if (select private.staff_can(old.branch, 'offers')) then keys := keys || array['cotd']; end if;
  if (select private.staff_can(old.branch, 'menu')) then keys := keys || array['flavours']; end if;
  foreach k in array keys loop
    if new.settings ? k then keep := keep || jsonb_build_object(k, new.settings -> k); end if;
  end loop;
  new.settings := old.settings || keep;
  if not ((select private.staff_can(old.branch, 'offers')) or (select private.staff_can(old.branch, 'website'))) then new.offers := old.offers; end if;
  return new;
end;
$$;

-- the logs
alter policy "staff read their branch stock log" on public.stock_log using ((select private.may(branch, 'logs')));

-- orders: cancelling needs the right
create or replace function private.orders_rights()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled'
     and exists (select 1 from public.staff s where s.user_id = (select private.my_uuid()) and s.role in ('barista', 'supervisor'))
     and not (select private.may(old.branch, 'cancel')) then
    raise exception 'not allowed to cancel' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.orders_rights() from public, anon, authenticated;
create or replace trigger orders_0_rights before update of status on public.orders
  for each row execute function private.orders_rights();

-- the discount, the gift and the customers report ask for their right (their own text is kept, one check is swapped)
do $$
declare d text; n text;
begin
  select pg_get_functiondef('public.order_set_discount(uuid, text, integer)'::regprocedure) into d;
  n := replace(d, 'not private.is_staff(o.branch) then', 'not private.may(o.branch, ''discount'') then');
  if n = d and position('private.may(o.branch, ''discount'')' in d) = 0 then raise exception 'order_set_discount: check not found'; end if;
  execute n;
  select pg_get_functiondef('public.order_replenish(uuid, text[], text, text)'::regprocedure) into d;
  n := replace(d, 'not private.is_staff(o.branch) then', 'not private.may(o.branch, ''gift'') then');
  if n = d and position('private.may(o.branch, ''gift'')' in d) = 0 then raise exception 'order_replenish: check not found'; end if;
  execute n;
  select pg_get_functiondef('public.customer_report(text, timestamptz, timestamptz, text[], text[])'::regprocedure) into d;
  n := replace(d, 'not exists (select 1 from public.staff s where s.user_id = (select private.my_uuid()) and s.role = ''manager'' and (s.branch is null or s.branch = p_branch)) then', 'not private.may(p_branch, ''analytics'') then');
  if n = d and position('private.may(p_branch, ''analytics'')' in d) = 0 then raise exception 'customer_report: check not found'; end if;
  execute n;
end $$;
