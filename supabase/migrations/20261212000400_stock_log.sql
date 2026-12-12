-- Stock log (owner, 2026-12-12: asked for the times items went out of stock and came back since 1 December; nothing
-- kept them, "Yes, add the log"). One row each time a menu item's in_stock changes: off or on, when, by whom
-- (null = by itself, when its time was up), and for an "off" the time it was set to come back.
create table if not exists public.stock_log (
  id bigint generated always as identity primary key,
  branch text not null,
  item text not null,
  went text not null check (went in ('off', 'on')),
  at timestamptz not null default now(),
  until timestamptz,   -- off only: when it comes back by itself; null = until staff change it
  by_name text         -- the staff member; null = by itself
);
create index if not exists stock_log_branch_at on public.stock_log (branch, at desc);
alter table public.stock_log enable row level security;
revoke all on public.stock_log from anon, authenticated;
grant select on public.stock_log to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'stock_log' and policyname = 'staff read their branch stock log') then
    create policy "staff read their branch stock log" on public.stock_log for select to authenticated
      using ((select private.is_staff(branch)));
  end if;
end $$;

create or replace function private.menu_items_stock_log()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.in_stock is distinct from old.in_stock then
    insert into public.stock_log (branch, item, went, until, by_name)
    values (new.branch, new.name, case when new.in_stock then 'on' else 'off' end,
      case when new.in_stock then null else new.out_until end,
      (select coalesce(nullif(s.name, ''), 'Staff') from public.staff s where s.user_id = (select private.my_uuid()) limit 1));
  end if;
  return null;
end;
$$;
revoke all on function private.menu_items_stock_log() from public, anon, authenticated;
create or replace trigger menu_items_stock_log after update of in_stock on public.menu_items
  for each row execute function private.menu_items_stock_log();
