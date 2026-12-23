-- Notes for the customers reports' AI analyst (owner's side, 2026-12-23: "add a way in website for the owner to put his
-- inputs, so the agent takes it into account when sending the new report"). One standing note per branch, written on
-- the dashboard's Customers page by a manager of the branch (or the owner-level account) and read by the crm-report
-- function, which hands it to the analyst with the figures. Nobody else reads it: it is not part of the public settings.
create table if not exists public.crm_notes (
  branch text primary key references public.branches(id) on delete cascade,
  note text not null default '' check (char_length(note) <= 2000),
  updated_at timestamptz not null default now()
);
alter table public.crm_notes enable row level security;
revoke all on public.crm_notes from anon, public;
grant select, insert, update on public.crm_notes to authenticated;

create policy "managers read their branch's AI notes" on public.crm_notes for select to authenticated
  using ((select private.is_manager(branch)));
create policy "managers write their branch's AI notes" on public.crm_notes for insert to authenticated
  with check ((select private.is_manager(branch)));
create policy "managers change their branch's AI notes" on public.crm_notes for update to authenticated
  using ((select private.is_manager(branch))) with check ((select private.is_manager(branch)));
