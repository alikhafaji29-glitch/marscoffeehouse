-- The branch settings table itself becomes staff-only (code review, 2026-12-23): pages read the public copy
-- (branch_settings, 20261223000200). Apply only after the site's live build reads that view, or open pages lose their
-- settings (pause, fees, offers) until they reload.
alter policy "branch settings are public" on public.branch_config to authenticated using ((select private.is_staff(branch)));
alter policy "branch settings are public" on public.branch_config rename to "staff read their branch's settings";
revoke select on public.branch_config from anon;
