-- The customers (CRM) reports' schedule (owner, 2026-12-23: "the daily will be sent at 5:00 pm , the weekly will be sent
-- at 5:01 pm friday"). pg_cron runs in UTC; Iraq is UTC+3. live=1: the period ends at the sending time (daily = today
-- from 00:00 up to 17:00; weekly = the 7 days up to Friday 17:01). Already run on the live database on 2026-12-23.
select cron.schedule('mars-crm-daily', '0 14 * * *', $c$
  select net.http_get(
    url := 'https://tmvvcejuvypzhybmygmc.supabase.co/functions/v1/crm-report?kind=daily&live=1',
    headers := jsonb_build_object('x-report-key', (select decrypted_secret from vault.decrypted_secrets where name = 'daily_report_key')),
    timeout_milliseconds := 90000);
  $c$);
select cron.schedule('mars-crm-weekly', '1 14 * * 5', $c$
  select net.http_get(
    url := 'https://tmvvcejuvypzhybmygmc.supabase.co/functions/v1/crm-report?kind=weekly&live=1',
    headers := jsonb_build_object('x-report-key', (select decrypted_secret from vault.decrypted_secrets where name = 'daily_report_key')),
    timeout_milliseconds := 90000);
  $c$);
