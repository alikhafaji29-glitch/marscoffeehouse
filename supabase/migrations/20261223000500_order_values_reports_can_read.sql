-- Three values of an order are turned into numbers by the reports (customer_report, report_extras). An order written by
-- hand with a wrong one (a pre-order time that is not a number, a quantity of many digits, a stage time that is not a
-- whole number) made the Smart report fail for its branch and took the extra sections out of the weekly PDF (code
-- review, second pass, 2026-12-23). Such an order is now refused when it is placed; the site never writes one.
alter table public.orders
  add constraint orders_want_at_check check (offer is null or not (offer ? 'wantAt') or jsonb_typeof(offer->'wantAt') = 'null' or (offer->>'wantAt') ~ '^\d{1,15}$'),
  add constraint orders_item_qty_check check (array_to_string(items, E'\n') !~ '×\d{5,}\s*(\n|$)'),
  add constraint orders_history_at_check check (history is null or jsonb_typeof(history) <> 'array'
    or not jsonb_path_exists(history, '$[*] ? (@.at.type() != "number" || @.at != @.at.floor() || @.at > 999999999999999 || @.at < 0)'));
