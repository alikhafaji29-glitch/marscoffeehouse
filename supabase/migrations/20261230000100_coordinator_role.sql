-- A fourth staff role, coordinator (owner, 2026-12-30). Like a supervisor or a barista it has the orders plus what
-- the branch's manager switches on for it (Tools, Roles); until the manager sets them it starts with a supervisor's.
-- The limits were written as "role in ('barista', 'supervisor')", so any other role passed as a manager would: they
-- now read "anyone who is not a manager", which also covers a role added later.
alter table public.staff drop constraint staff_role_check;
alter table public.staff add constraint staff_role_check check (role = any (array['barista'::text, 'manager'::text, 'supervisor'::text, 'coordinator'::text]));

create or replace function private.staff_can(for_branch text, r text)
 returns boolean language sql stable security definer set search_path to ''
as $function$
  select exists (
    select 1 from public.staff s
    where s.user_id = (select private.my_uuid()) and s.role <> 'manager' and (s.branch is null or s.branch = for_branch)
      and coalesce((select (c.settings -> 'roles' -> s.role ->> r)::boolean from public.branch_config c where c.branch = for_branch),
        case when r in ('stock', 'events', 'offers') then s.role in ('supervisor', 'coordinator') when r in ('cancel', 'discount', 'gift') then true else false end));
$function$;

create or replace function private.orders_rights()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled'
     and exists (select 1 from public.staff s where s.user_id = (select private.my_uuid()) and s.role <> 'manager')
     and not (select private.may(old.branch, 'cancel')) then
    raise exception 'not allowed to cancel' using errcode = '42501';
  end if;
  return new;
end;
$function$;

create or replace function private.menu_items_supervisor()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare n public.menu_items;
begin
  if (select private.is_manager(old.branch)) or (select private.staff_can(old.branch, 'menu'))
     or not exists (select 1 from public.staff s where s.user_id = (select private.my_uuid()) and s.role <> 'manager') then
    return new;
  end if;
  n := new; new := old;
  if (select private.staff_can(old.branch, 'stock')) then new.in_stock := n.in_stock; new.out_until := n.out_until; new.hide_out := n.hide_out; end if;
  if (select private.staff_can(old.branch, 'prices')) then new.prices := n.prices; end if;
  return new;
end;
$function$;

create or replace function private.branch_config_supervisor()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare keys text[] := '{}';
begin
  if (select private.is_manager(old.branch)) or not exists (select 1 from public.staff s where s.user_id = (select private.my_uuid()) and s.role <> 'manager') then
    return new;
  end if;
  if (select private.staff_can(old.branch, 'events')) then keys := keys || array['events']; end if;
  if (select private.staff_can(old.branch, 'tools')) then keys := keys || array['paused', 'pauseMsg', 'phone', 'reach', 'whatsapp', 'delivery', 'pickup', 'lead', 'drivers', 'shops']; end if;
  if (select private.staff_can(old.branch, 'website')) then keys := keys || array['fees', 'xmas', 'home', 'shopItems', 'slides', 'texts', 'cotd', 'lastAdd']; end if;
  if (select private.staff_can(old.branch, 'offers')) then keys := keys || array['cotd']; end if;
  if (select private.staff_can(old.branch, 'menu')) then keys := keys || array['flavours']; end if;
  new.settings := (old.settings - keys) || coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(new.settings) e where e.key = any(keys)), '{}'::jsonb);
  if not ((select private.staff_can(old.branch, 'offers')) or (select private.staff_can(old.branch, 'website'))) then new.offers := old.offers; end if;
  return new;
end;
$function$;
