-- Every Erbil order but a combo (which has its own offer fee), a free replacement and a gift pays 500 IQD, delivery or pickup (owner, 2026-12-11).
-- The database decides the Erbil service fee and puts it in the total, whatever the page sent, like orders_offer_fee.
-- Applied with the live push of the service fee (2026-12-11).
create or replace function private.orders_service_fee()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  want integer := case when new.branch = 'erbil' and new.offer is null and new.replenish is null and new.gift_to is null then 500 else 0 end;
  sent integer := coalesce(new.service_fee, 0);
begin
  if want <> sent then
    new.total := greatest(new.total - sent + want, 0);
  end if;
  new.service_fee := want;
  return new;
end;
$$;

create or replace trigger orders_service_fee before insert on public.orders
  for each row execute function private.orders_service_fee();
