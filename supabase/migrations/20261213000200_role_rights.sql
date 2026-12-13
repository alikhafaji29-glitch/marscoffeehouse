-- What a barista and a supervisor may do besides the orders is set by the branch's manager (owner, 2026-12-13: "add
-- controls for manager to control roles for supervisor and barista"; chosen: what each role can do, each branch's
-- manager). Three rights per branch and role in branch_config.settings -> 'roles' -> <role> -> <right>:
--   stock  : switch a menu item's stock (in_stock, out_until, hide_out), nothing else on the menu
--   events : change the branch's events (settings -> 'events') and add an event's pictures
--   offers : change the branch's offers (the offers column)
-- Not set = as before: a supervisor may, a barista may not. Only a manager can change 'roles' (the guard below keeps
-- everything else in settings as it was for anyone who is not a manager).
create or replace function private.staff_can(for_branch text, r text)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from public.staff s
    where s.user_id = (select private.my_uuid()) and s.role in ('barista', 'supervisor') and (s.branch is null or s.branch = for_branch)
      and coalesce((select (c.settings -> 'roles' -> s.role ->> r)::boolean from public.branch_config c where c.branch = for_branch), s.role = 'supervisor'));
$$;
revoke all on function private.staff_can(text, text) from public, anon;
grant execute on function private.staff_can(text, text) to authenticated;

alter policy "supervisors switch their branch's stock" on public.menu_items
  using ((select private.staff_can(branch, 'stock'))) with check ((select private.staff_can(branch, 'stock')));
alter policy "supervisors change their branch's events and offers" on public.branch_config
  using ((select private.staff_can(branch, 'events')) or (select private.staff_can(branch, 'offers')))
  with check ((select private.staff_can(branch, 'events')) or (select private.staff_can(branch, 'offers')));
alter policy "supervisors save their branch's events and offers" on public.branch_config
  with check ((select private.staff_can(branch, 'events')) or (select private.staff_can(branch, 'offers')));
alter policy "supervisors add event pictures" on storage.objects
  with check (bucket_id = 'menu' and (storage.filename(name)) like 'season-%' and (select private.staff_can((storage.foldername(name))[1], 'events')));

-- a barista's or supervisor's change to a menu item keeps only the stock switch
create or replace function private.menu_items_supervisor()
returns trigger language plpgsql security definer set search_path to '' as $$
declare s boolean; u timestamptz; h boolean;
begin
  if (select private.staff_can(old.branch, 'stock')) and not (select private.is_manager(old.branch)) then
    s := new.in_stock; u := new.out_until; h := new.hide_out;
    new := old;
    new.in_stock := s; new.out_until := u; new.hide_out := h;
  end if;
  return new;
end;
$$;

-- a barista's or supervisor's change to the branch's settings keeps only what the role may change
create or replace function private.branch_config_supervisor()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if not (select private.is_manager(old.branch)) and exists (select 1 from public.staff s where s.user_id = (select private.my_uuid()) and s.role in ('barista', 'supervisor')) then
    new.settings := old.settings || case when (select private.staff_can(old.branch, 'events')) and new.settings ? 'events' then jsonb_build_object('events', new.settings -> 'events') else '{}'::jsonb end;
    if not (select private.staff_can(old.branch, 'offers')) then new.offers := old.offers; end if;
  end if;
  return new;
end;
$$;
