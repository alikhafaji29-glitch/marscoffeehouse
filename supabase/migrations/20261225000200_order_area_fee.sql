-- Kirkuk delivery areas (owner, 2026-12-25): the area the customer picked at checkout, from the delivery company's
-- price list, and that area's delivery fee. Staff can change the fee on the order card (1,000 / 2,000 / 3,000).
alter table public.orders add column if not exists area text;
alter table public.orders add column if not exists area_fee integer;
alter table public.orders drop constraint if exists orders_area_check;
alter table public.orders add constraint orders_area_check check (area is null or char_length(area) <= 80);
alter table public.orders drop constraint if exists orders_area_fee_check;
alter table public.orders add constraint orders_area_fee_check check (area_fee is null or area_fee in (1000, 2000, 3000));
