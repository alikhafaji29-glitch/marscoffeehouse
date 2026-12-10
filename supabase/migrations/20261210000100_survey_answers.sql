-- Customer surveys after an online order (owner, 2026-12-10: the owner is thinking of a new lentil soup, "شوربة عدس",
-- a traditional soup made a new way; ask customers whether they would try it, whether as part of the morning offer,
-- and if not what they suggest). One answer per order and survey; the customer who placed the order writes it, the
-- branch's staff read it. The branch is copied from the order by the database, never sent by the page.
create table if not exists public.survey_answers (
  id bigint generated always as identity primary key,
  survey text not null check (survey in ('lentil-soup')),
  order_uid uuid not null references public.orders (uid) on delete cascade,
  branch text not null default '',
  try text not null check (try in ('yes', 'maybe', 'no')),
  morning text check (morning in ('yes', 'other', 'unsure')),
  tags text[] not null default '{}' check (cardinality(tags) <= 8),
  comment text check (char_length(comment) <= 500),
  lang text check (lang in ('en', 'ar', 'ku')),
  created_at timestamptz not null default now(),
  unique (survey, order_uid)
);
create index if not exists survey_answers_branch on public.survey_answers (survey, branch, created_at desc);
alter table public.survey_answers enable row level security;

create or replace function public.survey_answers_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.branch := (select o.branch from public.orders o where o.uid = new.order_uid);
  new.created_at := now();
  return new;
end;
$$;
revoke all on function public.survey_answers_before_insert() from public, anon, authenticated;
drop trigger if exists survey_answers_before_insert on public.survey_answers;
create trigger survey_answers_before_insert before insert on public.survey_answers
  for each row execute function public.survey_answers_before_insert();

drop policy if exists "customers answer for their own orders" on public.survey_answers;
create policy "customers answer for their own orders" on public.survey_answers for insert to authenticated
  with check (exists (select 1 from public.orders o where o.uid = order_uid
    and (o.customer_id = (select private.my_uuid()) or o.clerk_id = (select private.clerk_id()))));
drop policy if exists "staff read their branch's survey answers" on public.survey_answers;
create policy "staff read their branch's survey answers" on public.survey_answers for select to authenticated
  using ((select private.is_staff(branch)));

revoke all on public.survey_answers from anon, authenticated;
grant select on public.survey_answers to authenticated;
grant insert (survey, order_uid, try, morning, tags, comment, lang) on public.survey_answers to authenticated;
