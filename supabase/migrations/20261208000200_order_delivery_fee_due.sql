-- Christmas Collection under 6,000 IQD (owner, 2026-12-08: "make the user able to order but the delivery fee will be
-- added; for the staff side mention if it's free delivery or not, including the printed receipt"): a Kirkuk delivery
-- order with Christmas Collection items that did not reach free delivery says the delivery fee is due. Older: false.
alter table public.orders add column if not exists delivery_fee_due boolean not null default false;
grant insert (delivery_fee_due) on public.orders to authenticated;
