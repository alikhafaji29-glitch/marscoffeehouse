-- A 500 IQD service fee on Erbil delivery orders (owner, 2026-12-11: "add 500 IQD service fee for erbil only").
-- Pickup pays none, as with the combos' fee (owner, 2026-10-26); a combo order keeps its own offer fee instead.
-- The field only; the database check that sets it comes with the live push (20261211000200), so live orders are not
-- charged before the live page shows the fee.
alter table public.orders add column if not exists service_fee integer not null default 0 check (service_fee >= 0);
grant insert (service_fee) on public.orders to authenticated;
