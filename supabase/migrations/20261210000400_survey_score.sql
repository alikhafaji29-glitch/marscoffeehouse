-- The survey as a 1 to 5 scale (owner, 2026-12-10: "make it in a scale from 1 to 5, to show the owner and let him
-- decide the approach"): how much the customer would like to try it, 1 not at all to 5 very much. Kept with the
-- answer; try is still filled (3 and up: yes, 1 and 2: no) so both versions add up the same way.
alter table public.survey_answers add column if not exists score smallint check (score between 1 and 5);
grant insert (score) on public.survey_answers to authenticated;
