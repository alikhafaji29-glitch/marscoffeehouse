-- Christmas Collection free delivery (owner, 2026-12-08: Kirkuk, "free delivery when the basket is 6000 IQD and above
-- for the new Christmas Collection"): the order says so, for the staff card and the driver. Older orders: false.
alter table public.orders add column if not exists free_delivery boolean not null default false;
grant insert (free_delivery) on public.orders to authenticated;
