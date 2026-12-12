-- The service fee is the branch's own setting since 2026-12-12 (Dashboard → Website; owner: "we need more control on staff
-- page"): branch_config.settings -> fees -> service, in IQD, 0 = none. A branch that saved none keeps what the check did
-- before: Erbil 500, the others 0. As before: a combo (its own offer fee), a free replacement and a gift pay none, and the
-- database puts the fee in the total whatever the page sent.
-- To apply with the live push of the Website page (the live site's own code charges a fixed 500 in Erbil until then).
create or replace function private.orders_service_fee()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  own text := (select c.settings -> 'fees' ->> 'service' from public.branch_config c where c.branch = new.branch);
  fee integer := case when own ~ '^\d{1,7}$' then own::integer when new.branch = 'erbil' then 500 else 0 end;
  want integer := case when new.offer is null and new.replenish is null and new.gift_to is null then fee else 0 end;
  sent integer := coalesce(new.service_fee, 0);
begin
  if want <> sent then
    new.total := greatest(new.total - sent + want, 0);
  end if;
  new.service_fee := want;
  return new;
end;
$$;
