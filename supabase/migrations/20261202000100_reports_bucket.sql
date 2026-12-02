-- owner, 2026-12-02: copies of the weekly / monthly report PDFs to download (edge function report-pdf). Private: no policy
-- for anyone; only the server (service role) writes them and makes short-lived download links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reports', 'reports', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;
