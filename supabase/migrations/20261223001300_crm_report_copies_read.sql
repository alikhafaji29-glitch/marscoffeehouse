-- The dashboard's CRM report page lists the kept copies of the customers reports sent to the owner (owner's side,
-- 2026-12-23: "name it crm report, with a copy of the daily reports, and a copy of the weekly reports"). The copies are
-- in the private bucket `reports` under customers/sent/, one file per branch, the branch in the file's name
-- ("Mars daily customers report Erbil 2026-12-23.pdf"). A manager reads their branch's, the owner-level account both.
create policy "managers read their branch's kept customers reports" on storage.objects for select to authenticated
using (bucket_id = 'reports' and name like 'customers/sent/%'
  and (select private.is_manager(case when name like '% Erbil %' then 'erbil' when name like '% Kirkuk %' then 'kirkuk' else '-' end)));
