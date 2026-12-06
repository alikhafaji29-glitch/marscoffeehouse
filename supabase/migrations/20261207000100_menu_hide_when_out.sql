-- Hide a sold-out item (owner, 2026-12-07: "when item is sold out add the ability to hide it"): while an item is out of
-- stock, staff may hide it from customers instead of showing it as "Sold out". It shows again when it is back in stock.
alter table public.menu_items add column if not exists hide_out boolean not null default false;
grant update (hide_out) on public.menu_items to authenticated;
