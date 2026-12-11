-- A 500 IQD service fee on Erbil orders (owner, 2026-12-11), delivery or pickup; a combo order keeps its own offer fee.
-- The field only; the database check that sets it comes with the live push (20261211000200), so live orders are not
-- charged before the live page shows the fee.
alter table public.orders add column if not exists service_fee integer not null default 0 check (service_fee >= 0);
grant insert (service_fee) on public.orders to authenticated;
