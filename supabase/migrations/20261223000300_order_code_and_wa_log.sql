-- Two more fixes from the code review of 2026-12-23.

-- 1. An order's number is 'M' and six digits made on the customer's phone, so two orders could share one (11 numbers
--    were shared among the first 4,707 orders). The database now gives a new order another free number when its own is
--    taken; the customer's page reads the number back with the order's stage (src/sync.ts).
create or replace function private.orders_code_unique()
returns trigger language plpgsql security definer set search_path = '' as $$
declare n int := 0;
begin
  while exists (select 1 from public.orders o where o.code = new.code and o.uid <> new.uid) and n < 20 loop
    new.code := 'M' || lpad(floor(random() * 1000000)::int::text, 6, '0');
    n := n + 1;
  end loop;
  return new;
end;
$$;
drop trigger if exists orders_code_unique on public.orders;
create trigger orders_code_unique before insert on public.orders for each row execute function private.orders_code_unique();
create index if not exists orders_code_idx on public.orders (code);

-- 2. The WhatsApp log follows the Logs right, as the stock log has since 2026-12-13: before, any staff sign-in of the
--    branch could read it even when their role's Logs right was off.
alter policy "staff read their branch's whatsapp log" on public.wa_messages using ((select private.may(branch, 'logs')));
