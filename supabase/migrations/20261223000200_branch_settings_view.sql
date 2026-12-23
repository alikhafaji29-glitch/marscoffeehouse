-- The public copy of a branch's settings (code review, 2026-12-23): everything the website needs, without the delivery
-- companies (names, phones, shares) and the role rights, which only staff need. Pages read this view; the table itself
-- becomes staff-only once every open page reads the view (20261223000400).
create or replace view public.branch_settings as
  select branch, settings - 'drivers' - 'roles' as settings, offers from public.branch_config;
revoke all on public.branch_settings from public, anon, authenticated;
grant select on public.branch_settings to anon, authenticated;
