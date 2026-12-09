-- The survey now opens right after the order is placed, before the order tracking (owner, 2026-12-10), so the order
-- may not have reached the database yet: survey_seen answers null (not known yet) until it has, and the page asks
-- again. True / false as before once the order is there.
create or replace function public.survey_seen(p_survey text, p_order uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when o.uid is null then null else exists (
    select 1 from public.survey_answers a where a.survey = p_survey
      and (a.order_uid = o.uid or a.phone_key = private.phone_key(coalesce(nullif(o.delivery_phone, ''), o.customer_phone)))) end
  from (select 1) one
  left join public.orders o on o.uid = p_order and (o.customer_id = (select private.my_uuid()) or o.clerk_id = (select private.clerk_id()))
$$;
revoke all on function public.survey_seen(text, uuid) from public, anon;
grant execute on function public.survey_seen(text, uuid) to authenticated;
