-- Slide videos staff upload (Dashboard → Website; owner, 2026-12-12: "add the three most useful"). The `menu` bucket takes
-- pictures up to 1 MB only, so the top slides' videos get a bucket of their own: public, MP4 / WebM up to 12 MB, a branch's
-- managers write under the branch's folder, as with menu photos. Customers do not read it from Supabase: the site asks
-- /api/media/... (functions/api/media), which keeps each file in Cloudflare's cache, so video traffic stays off the
-- Supabase plan.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site', 'site', true, 12582912, array['video/mp4', 'video/webm'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'managers see their branch''s site media') then
    create policy "managers see their branch's site media" on storage.objects
      for select to authenticated
      using (bucket_id = 'site' and (select private.is_manager((storage.foldername(name))[1])));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'managers add their branch''s site media') then
    create policy "managers add their branch's site media" on storage.objects
      for insert to authenticated
      with check (bucket_id = 'site' and exists (select 1 from public.branches b where b.id = (storage.foldername(name))[1]) and (select private.is_manager((storage.foldername(name))[1])));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'managers remove their branch''s site media') then
    create policy "managers remove their branch's site media" on storage.objects
      for delete to authenticated
      using (bucket_id = 'site' and (select private.is_manager((storage.foldername(name))[1])));
  end if;
end $$;
