-- The evening customers report (owner's side, 2026-12-23: "add new task to see evening orders, that will be sent on
-- 1:00 am next day, same ai action"): every day at 1:00 am Iraq time (22:00 UTC) for the 8 hours before, 5:00 pm to
-- 1:00 am, the hours the 5:00 pm daily report leaves out; with the AI analyst's first page.
select cron.schedule('mars-crm-evening', '0 22 * * *', $$
  select net.http_get(
    url := 'https://tmvvcejuvypzhybmygmc.supabase.co/functions/v1/crm-report?kind=evening&agent=1',
    headers := jsonb_build_object('x-report-key', (select decrypted_secret from vault.decrypted_secrets where name = 'daily_report_key')),
    timeout_milliseconds := 140000);
  $$);
