-- The scheduled customers reports go out with the AI analyst's first page (owner, 2026-12-23: "i want the scheduled
-- tasks to be agentic, to be sent to the owner"; "yes switch them"). Same times as before (daily 5:00 pm, weekly
-- Friday 5:01 pm, Iraq); the call now asks for ?agent=1 and waits longer, as the analyst takes about half a minute.
-- If the analyst fails, the function sends the report with its tables only.
select cron.schedule('mars-crm-daily', '0 14 * * *', $$
  select net.http_get(
    url := 'https://tmvvcejuvypzhybmygmc.supabase.co/functions/v1/crm-report?kind=daily&live=1&agent=1',
    headers := jsonb_build_object('x-report-key', (select decrypted_secret from vault.decrypted_secrets where name = 'daily_report_key')),
    timeout_milliseconds := 140000);
  $$);
select cron.schedule('mars-crm-weekly', '1 14 * * 5', $$
  select net.http_get(
    url := 'https://tmvvcejuvypzhybmygmc.supabase.co/functions/v1/crm-report?kind=weekly&live=1&agent=1',
    headers := jsonb_build_object('x-report-key', (select decrypted_secret from vault.decrypted_secrets where name = 'daily_report_key')),
    timeout_milliseconds := 140000);
  $$);
