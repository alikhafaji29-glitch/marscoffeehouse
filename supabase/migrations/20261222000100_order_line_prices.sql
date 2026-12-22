-- Each order line's price, for the printed receipt (owner, 2026-12-22: "separate each item, type each one's price").
-- line_prices: the line's text -> its amount in IQD (unit price x quantity), as the customer's page worked it out. It is
-- optional and nothing reads it but the receipt: an order placed before this, or a line staff added later, has none.
alter table public.orders add column if not exists line_prices jsonb;
grant insert (line_prices) on public.orders to authenticated;
