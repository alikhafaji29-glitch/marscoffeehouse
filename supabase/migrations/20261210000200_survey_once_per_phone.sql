-- The survey asks each customer once (owner, 2026-12-10: "ask the customer once; if the same number ordered twice don't
-- ask them twice"). Each answer keeps the order's phone number (its last 9 digits, set by the database from the order),
-- one answer per survey and number; "Not now" is kept too (try = 'skip'), so it is not asked again either.
-- survey_seen(order) tells the page whether the number on that order already answered or skipped; it answers only
-- for an order of the caller's own, so nobody can look up other people's numbers.
alter table public.survey_answers add column if not exists phone_key text;
alter table public.survey_answers drop constraint if exists survey_answers_try_check;
alter table public.survey_answers add constraint survey_answers_try_check check (try in ('yes', 'maybe', 'no', 'skip'));
create unique index if not exists survey_answers_phone on public.survey_answers (survey, phone_key) where phone_key is not null;

create or replace function private.phone_key(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 9), '')
$$;

create or replace function public.survey_answers_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select o.branch, private.phone_key(coalesce(nullif(o.delivery_phone, ''), o.customer_phone)) into new.branch, new.phone_key
  from public.orders o where o.uid = new.order_uid;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function public.survey_answers_before_insert() from public, anon, authenticated;

create or replace function public.survey_seen(p_survey text, p_order uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orders o
    join public.survey_answers a on a.survey = p_survey
      and (a.order_uid = o.uid or a.phone_key = private.phone_key(coalesce(nullif(o.delivery_phone, ''), o.customer_phone)))
    where o.uid = p_order and (o.customer_id = (select private.my_uuid()) or o.clerk_id = (select private.clerk_id())))
$$;
revoke all on function public.survey_seen(text, uuid) from public, anon;
grant execute on function public.survey_seen(text, uuid) to authenticated;
