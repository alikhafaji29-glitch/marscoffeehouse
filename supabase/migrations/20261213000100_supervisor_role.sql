-- A third staff role: supervisor (owner, 2026-12-13: "need new users with limited access to the website, lets call it
-- supervisor"; chosen: Orders and Dashboard, Menu and stock with "Stock only", Events and Offers).
-- A supervisor may: handle orders like a barista; switch an item's stock (in_stock, out_until, hide_out) and nothing
-- else on the menu; change the branch's events and offers and nothing else in its settings; upload an event's pictures.
-- Everything else stays a manager's. The limits are kept here, not only in the dashboard.
alter table public.staff drop constraint if exists staff_role_check;
alter table public.staff add constraint staff_role_check check (role in ('barista', 'manager', 'supervisor'));

create or replace function private.is_supervisor(for_branch text)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.staff s where s.user_id = (select private.my_uuid()) and s.role = 'supervisor' and (s.branch is null or s.branch = for_branch));
$$;
revoke all on function private.is_supervisor(text) from public, anon;
grant execute on function private.is_supervisor(text) to authenticated;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'menu_items' and policyname = 'supervisors switch their branch''s stock') then
    create policy "supervisors switch their branch's stock" on public.menu_items for update to authenticated
      using ((select private.is_supervisor(branch))) with check ((select private.is_supervisor(branch)));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'branch_config' and policyname = 'supervisors change their branch''s events and offers') then
    create policy "supervisors change their branch's events and offers" on public.branch_config for update to authenticated
      using ((select private.is_supervisor(branch))) with check ((select private.is_supervisor(branch)));
  end if;
  -- the dashboard saves with an upsert, which asks the insert rule too; the branch's row already exists
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'branch_config' and policyname = 'supervisors save their branch''s events and offers') then
    create policy "supervisors save their branch's events and offers" on public.branch_config for insert to authenticated
      with check ((select private.is_supervisor(branch)));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'supervisors add event pictures') then
    create policy "supervisors add event pictures" on storage.objects for insert to authenticated
      with check (bucket_id = 'menu' and (storage.filename(name)) like 'season-%' and (select private.is_supervisor((storage.foldername(name))[1])));
  end if;
end $$;

-- a supervisor's change to a menu item keeps only the stock switch; anything else stays as it was
create or replace function private.menu_items_supervisor()
returns trigger language plpgsql security definer set search_path to '' as $$
declare s boolean; u timestamptz; h boolean;
begin
  if (select private.is_supervisor(old.branch)) and not (select private.is_manager(old.branch)) then
    s := new.in_stock; u := new.out_until; h := new.hide_out;
    new := old;
    new.in_stock := s; new.out_until := u; new.hide_out := h;
  end if;
  return new;
end;
$$;
revoke all on function private.menu_items_supervisor() from public, anon, authenticated;
create or replace trigger menu_items_0_supervisor before update on public.menu_items
  for each row execute function private.menu_items_supervisor();

-- a supervisor's change to the branch's settings keeps only the events (and the offers column); the rest stays
create or replace function private.branch_config_supervisor()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if (select private.is_supervisor(old.branch)) and not (select private.is_manager(old.branch)) then
    new.settings := old.settings || case when new.settings ? 'events' then jsonb_build_object('events', new.settings -> 'events') else '{}'::jsonb end;
  end if;
  return new;
end;
$$;
revoke all on function private.branch_config_supervisor() from public, anon, authenticated;
create or replace trigger branch_config_0_supervisor before update on public.branch_config
  for each row execute function private.branch_config_supervisor();
