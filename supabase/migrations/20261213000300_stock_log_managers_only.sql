-- The stock log (who switched an item out of stock, and when) is the manager's alone (owner, 2026-12-13: "add a log
-- only for manager to see who and when an item has been switched as out of stock").
alter policy "staff read their branch stock log" on public.stock_log using ((select private.is_manager(branch)));
