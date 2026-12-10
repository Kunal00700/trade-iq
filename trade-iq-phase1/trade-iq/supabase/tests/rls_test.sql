-- Run after the stub + migration. Exits with an error if any check fails.
\set ON_ERROR_STOP on
insert into auth.users values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');

-- ---- User A creates data ----
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
insert into public.accounts (id, name, currency, starting_balance) values ('aaaaaaaa-0000-4000-8000-000000000001', 'A USD', 'USD', 10000);
select public.save_trades('[{"trade":{"id":"aaaaaaaa-0000-4000-8000-0000000000a1","account_id":"aaaaaaaa-0000-4000-8000-000000000001","symbol":"XAUUSD","direction":"long","original_stop":1990,"commission":7,"created_at":"2026-03-02T08:00:00Z"},
  "executions":[{"id":"aaaaaaaa-0000-4000-8000-0000000000e1","side":"entry","price":2000,"quantity":1,"executed_at":"2026-03-02T08:00:00Z"},
                {"id":"aaaaaaaa-0000-4000-8000-0000000000e2","side":"exit","price":2010,"quantity":0.5,"executed_at":"2026-03-02T09:00:00Z"},
                {"id":"aaaaaaaa-0000-4000-8000-0000000000e3","side":"exit","price":2015,"quantity":0.5,"executed_at":"2026-03-02T10:00:00Z"}]}]'::jsonb);
-- Upsert again (edit): executions are replaced, not duplicated
select public.save_trades('[{"trade":{"id":"aaaaaaaa-0000-4000-8000-0000000000a1","account_id":"aaaaaaaa-0000-4000-8000-000000000001","symbol":"XAUUSD","direction":"long","notes":"edited","created_at":"2026-03-02T08:00:00Z"},
  "executions":[{"side":"entry","price":2000,"quantity":1,"executed_at":"2026-03-02T08:00:00Z"},{"side":"exit","price":2012,"quantity":1,"executed_at":"2026-03-02T09:00:00Z"}]}]'::jsonb);
do $$ begin
  if (select count(*) from public.executions) <> 2 then raise exception 'FAIL: executions not replaced'; end if;
  if (select notes from public.trades) <> 'edited' then raise exception 'FAIL: trade not updated'; end if;
  raise notice 'PASS: save_trades upsert replaces executions';
end $$;

-- Invalid: exit > entry must be rejected and roll back
do $$ begin
  perform public.save_trades('[{"trade":{"id":"aaaaaaaa-0000-4000-8000-0000000000a2","account_id":"aaaaaaaa-0000-4000-8000-000000000001","symbol":"XAUUSD","direction":"long"},
    "executions":[{"side":"entry","price":2000,"quantity":1,"executed_at":"2026-03-02T08:00:00Z"},{"side":"exit","price":2010,"quantity":2,"executed_at":"2026-03-02T09:00:00Z"}]}]'::jsonb);
  raise exception 'FAIL: over-closed trade accepted';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'PASS: rejected over-closed trade (%)', sqlerrm;
end $$;
do $$ begin
  perform public.save_trades('[{"trade":{"id":"aaaaaaaa-0000-4000-8000-0000000000a3","account_id":"aaaaaaaa-0000-4000-8000-000000000001","symbol":"XAUUSD","direction":"long"},
    "executions":[{"side":"entry","price":-5,"quantity":1,"executed_at":"2026-03-02T08:00:00Z"}]}]'::jsonb);
  raise exception 'FAIL: negative price accepted';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'PASS: rejected negative price';
end $$;

-- Storage: A can write only inside their own folder
insert into storage.objects (bucket_id, name) values ('screenshots', '11111111-1111-4111-8111-111111111111/t1/before.jpg');
do $$ begin
  insert into storage.objects (bucket_id, name) values ('screenshots', '22222222-2222-4222-8222-222222222222/t1/before.jpg');
  raise exception 'FAIL: wrote into another user folder';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'PASS: storage folder isolation';
end $$;

-- ---- User B cannot see or touch A's data ----
set request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
do $$ begin
  if (select count(*) from public.trades) <> 0 or (select count(*) from public.accounts) <> 0 or (select count(*) from public.executions) <> 0 then
    raise exception 'FAIL: user B can see user A rows';
  end if;
  if (select count(*) from storage.objects) <> 0 then raise exception 'FAIL: B sees A screenshots'; end if;
  raise notice 'PASS: user B sees nothing of user A';
end $$;
-- B tries to attach a trade to A's account (composite FK + RLS must block)
do $$ begin
  perform public.save_trades('[{"trade":{"id":"bbbbbbbb-0000-4000-8000-0000000000b1","account_id":"aaaaaaaa-0000-4000-8000-000000000001","symbol":"XAUUSD","direction":"long"},
    "executions":[{"side":"entry","price":2000,"quantity":1,"executed_at":"2026-03-02T08:00:00Z"}]}]'::jsonb);
  raise exception 'FAIL: B attached a trade to A account';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'PASS: cross-user account reference blocked (%)', sqlerrm;
end $$;
-- B tries to overwrite A's trade id
do $$ begin
  insert into public.accounts (id, name, currency) values ('bbbbbbbb-0000-4000-8000-000000000001', 'B', 'INR');
  perform public.save_trades('[{"trade":{"id":"aaaaaaaa-0000-4000-8000-0000000000a1","account_id":"bbbbbbbb-0000-4000-8000-000000000001","symbol":"XAUUSD","direction":"long"},
    "executions":[{"side":"entry","price":2000,"quantity":1,"executed_at":"2026-03-02T08:00:00Z"}]}]'::jsonb);
  raise exception 'FAIL: B overwrote A trade';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'PASS: cannot overwrite another user trade (%)', sqlerrm;
end $$;
update public.trades set notes = 'hacked' where id = 'aaaaaaaa-0000-4000-8000-0000000000a1';
delete from public.trades where id = 'aaaaaaaa-0000-4000-8000-0000000000a1';

-- ---- restore_backup for B replaces only B's data ----
select public.restore_backup('{
  "accounts":[{"id":"bbbbbbbb-0000-4000-8000-000000000002","name":"B restored","type":"personal","currency":"INR","broker":"","starting_balance":500000,"started_at":"2026-01-01T00:00:00Z","archived":false}],
  "cash_flows":[], "instruments":[],
  "trades":[{"id":"bbbbbbbb-0000-4000-8000-0000000000b2","account_id":"bbbbbbbb-0000-4000-8000-000000000002","symbol":"US30","direction":"short","commission":0,"swap":0,"fees":0,"slippage":0,"setup":"","timeframe":"","entry_reason":"","notes":"","reflection":"","source":"manual","needs_review":false,"created_at":"2026-01-02T00:00:00Z","updated_at":"2026-01-02T00:00:00Z"}],
  "executions":[{"id":"bbbbbbbb-0000-4000-8000-0000000000e1","trade_id":"bbbbbbbb-0000-4000-8000-0000000000b2","side":"entry","price":46500,"quantity":1,"executed_at":"2026-01-02T10:00:00Z"}],
  "settings":{"timezone":"Asia/Kolkata"}}'::jsonb);
do $$ begin
  if (select count(*) from public.accounts) <> 1 or (select name from public.accounts) <> 'B restored' then raise exception 'FAIL: restore'; end if;
  raise notice 'PASS: restore_backup replaced B data';
end $$;

-- ---- A's data is untouched ----
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
do $$ begin
  if (select count(*) from public.trades) <> 1 or (select notes from public.trades) <> 'edited' then raise exception 'FAIL: A data changed by B'; end if;
  raise notice 'PASS: A data intact after B update/delete/restore attempts';
end $$;

-- ---- Anonymous users get nothing ----
reset role;
set role anon;
do $$ begin
  perform 1 from public.trades;
  raise exception 'FAIL: anon can read trades';
exception when insufficient_privilege then
  raise notice 'PASS: anon has no access';
end $$;
reset role;
\echo ALL DATABASE CHECKS PASSED
