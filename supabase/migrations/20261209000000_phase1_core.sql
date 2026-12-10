-- TRADE IQ — Phase 1 core schema
-- Every table carries user_id and Row Level Security so each user sees only their own data.
-- Composite foreign keys (id, user_id) stop a row from pointing at another user's account or trade.

-- ---------------------------------------------------------------------------
-- Accounts and cash flows
-- ---------------------------------------------------------------------------
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  type text not null default 'personal' check (type in ('personal', 'prop')),
  currency text not null check (currency in ('USD', 'INR')),
  broker text not null default '',
  starting_balance numeric(18, 2) not null default 0 check (starting_balance >= 0),
  started_at timestamptz not null default now(),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.cash_flows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null,
  type text not null check (type in ('deposit', 'withdrawal')),
  amount numeric(18, 2) not null check (amount > 0),
  occurred_at timestamptz not null,
  note text not null default '',
  foreign key (account_id, user_id) references public.accounts (id, user_id) on delete cascade
);
create index cash_flows_account_idx on public.cash_flows (account_id);

-- ---------------------------------------------------------------------------
-- Instrument specifications (editable per user — brokers differ)
-- ---------------------------------------------------------------------------
create table public.instruments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  symbol text not null check (char_length(symbol) between 1 and 20),
  display_name text not null default '',
  contract_size numeric not null check (contract_size > 0),
  tick_size numeric not null check (tick_size > 0),
  tick_value numeric not null check (tick_value > 0),
  pip_size numeric not null check (pip_size > 0),
  pip_value numeric not null check (pip_value > 0),
  base_currency text not null default '',
  quote_currency text not null default 'USD',
  broker_symbols text[] not null default '{}',
  unique (user_id, symbol)
);

-- ---------------------------------------------------------------------------
-- Trades (parent trading idea) and executions (child fills)
-- ---------------------------------------------------------------------------
create table public.trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null,
  symbol text not null,
  direction text not null check (direction in ('long', 'short')),
  original_stop numeric check (original_stop is null or original_stop > 0),
  final_stop numeric check (final_stop is null or final_stop > 0),
  take_profit numeric check (take_profit is null or take_profit > 0),
  commission numeric(18, 4) not null default 0 check (commission >= 0),
  swap numeric(18, 4) not null default 0,
  fees numeric(18, 4) not null default 0 check (fees >= 0),
  slippage numeric(18, 4) not null default 0 check (slippage >= 0),
  broker_profit numeric(18, 4),
  mae_price numeric check (mae_price is null or mae_price > 0),
  mfe_price numeric check (mfe_price is null or mfe_price > 0),
  setup text not null default '',
  timeframe text not null default '',
  htf_bias text check (htf_bias in ('bullish', 'bearish', 'neutral')),
  entry_reason text not null default '',
  notes text not null default '',
  emotion text check (emotion in ('calm', 'fomo', 'revenge', 'fear', 'greedy', 'bored', 'confident')),
  confidence smallint check (confidence between 1 and 5),
  followed_plan boolean,
  reflection text not null default '',
  checklist jsonb,
  screenshot_before text,
  screenshot_after text,
  source text not null default 'manual' check (source in ('manual', 'quick', 'mt5', 'csv', 'demo')),
  external_id text,
  needs_review boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (account_id, user_id) references public.accounts (id, user_id) on delete restrict
);
create index trades_user_account_idx on public.trades (user_id, account_id);
-- The same broker ticket cannot be imported twice into one account.
create unique index trades_external_id_uq on public.trades (account_id, external_id) where external_id is not null;

create table public.executions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  trade_id uuid not null,
  side text not null check (side in ('entry', 'exit')),
  price numeric not null check (price > 0),
  quantity numeric not null check (quantity > 0),
  executed_at timestamptz not null,
  foreign key (trade_id, user_id) references public.trades (id, user_id) on delete cascade
);
create index executions_trade_idx on public.executions (trade_id);

create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Row Level Security: a user can only read and write rows where user_id = their id.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['accounts', 'cash_flows', 'instruments', 'trades', 'executions', 'user_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t || '_own_rows', t);
  end loop;
end $$;

revoke all on public.accounts, public.cash_flows, public.instruments, public.trades, public.executions, public.user_settings from anon;
grant select, insert, update, delete on public.accounts, public.cash_flows, public.instruments, public.trades, public.executions, public.user_settings to authenticated;

-- ---------------------------------------------------------------------------
-- save_trades: atomically upsert trades together with their executions.
-- Runs as the caller (security invoker) so RLS still applies.
-- ---------------------------------------------------------------------------
create or replace function public.save_trades(p_items jsonb)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  item jsonb;
  v public.trades;
  v_in numeric;
  v_out numeric;
  n integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be an array';
  end if;

  for item in select * from jsonb_array_elements(p_items) loop
    v := jsonb_populate_record(null::public.trades, item -> 'trade');
    if v.id is null then
      raise exception 'Trade id is required';
    end if;
    v.user_id := auth.uid();
    v.created_at := coalesce(v.created_at, now());
    v.updated_at := now();
    v.commission := coalesce(v.commission, 0);
    v.swap := coalesce(v.swap, 0);
    v.fees := coalesce(v.fees, 0);
    v.slippage := coalesce(v.slippage, 0);
    v.setup := coalesce(v.setup, '');
    v.timeframe := coalesce(v.timeframe, '');
    v.entry_reason := coalesce(v.entry_reason, '');
    v.notes := coalesce(v.notes, '');
    v.reflection := coalesce(v.reflection, '');
    v.source := coalesce(v.source, 'manual');
    v.needs_review := coalesce(v.needs_review, false);

    -- Replace the trade and its executions (delete is limited to the caller's rows by RLS).
    delete from public.trades where id = v.id;
    insert into public.trades select (v).*;

    insert into public.executions (id, user_id, trade_id, side, price, quantity, executed_at)
    select coalesce((e ->> 'id')::uuid, gen_random_uuid()), auth.uid(), v.id, e ->> 'side',
           (e ->> 'price')::numeric, (e ->> 'quantity')::numeric, (e ->> 'executed_at')::timestamptz
    from jsonb_array_elements(coalesce(item -> 'executions', '[]'::jsonb)) e;

    select coalesce(sum(quantity) filter (where side = 'entry'), 0),
           coalesce(sum(quantity) filter (where side = 'exit'), 0)
      into v_in, v_out
      from public.executions where trade_id = v.id;
    if v_in <= 0 then
      raise exception 'Trade % has no entry execution', v.id;
    end if;
    if v_out > v_in * 1.000000001 then
      raise exception 'Trade %: exit quantity % exceeds entry quantity %', v.id, v_out, v_in;
    end if;
    if exists (
      select 1 from public.executions x
      where x.trade_id = v.id and x.side = 'exit'
        and x.executed_at < (select min(executed_at) from public.executions where trade_id = v.id and side = 'entry')
    ) then
      raise exception 'Trade %: an exit is before the first entry', v.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- restore_backup: replace ALL of the caller's data in one transaction.
-- p = { accounts:[], cash_flows:[], instruments:[], trades:[], executions:[], settings:{} } (snake_case rows)
-- ---------------------------------------------------------------------------
create or replace function public.restore_backup(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  bad uuid;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  delete from public.trades where user_id = uid;
  delete from public.cash_flows where user_id = uid;
  delete from public.accounts where user_id = uid;
  delete from public.instruments where user_id = uid;

  insert into public.accounts
  select * from jsonb_populate_recordset(null::public.accounts,
    (select coalesce(jsonb_agg(a || jsonb_build_object('user_id', uid, 'created_at', now())), '[]') from jsonb_array_elements(coalesce(p -> 'accounts', '[]')) a));

  insert into public.cash_flows
  select * from jsonb_populate_recordset(null::public.cash_flows,
    (select coalesce(jsonb_agg(c || jsonb_build_object('user_id', uid)), '[]') from jsonb_array_elements(coalesce(p -> 'cash_flows', '[]')) c));

  insert into public.instruments
  select * from jsonb_populate_recordset(null::public.instruments,
    (select coalesce(jsonb_agg(i || jsonb_build_object('user_id', uid)), '[]') from jsonb_array_elements(coalesce(p -> 'instruments', '[]')) i));

  insert into public.trades
  select * from jsonb_populate_recordset(null::public.trades,
    (select coalesce(jsonb_agg(t || jsonb_build_object('user_id', uid)), '[]') from jsonb_array_elements(coalesce(p -> 'trades', '[]')) t));

  insert into public.executions
  select * from jsonb_populate_recordset(null::public.executions,
    (select coalesce(jsonb_agg(e || jsonb_build_object('user_id', uid)), '[]') from jsonb_array_elements(coalesce(p -> 'executions', '[]')) e));

  select t.id into bad from public.trades t
  where t.user_id = uid
    and coalesce((select sum(quantity) from public.executions x where x.trade_id = t.id and x.side = 'entry'), 0) <= 0
  limit 1;
  if bad is not null then
    raise exception 'Restore rejected: trade % has no entry execution', bad;
  end if;

  if p ? 'settings' then
    insert into public.user_settings (user_id, data, updated_at) values (uid, p -> 'settings', now())
    on conflict (user_id) do update set data = excluded.data, updated_at = now();
  end if;

  return jsonb_build_object(
    'accounts', (select count(*) from public.accounts where user_id = uid),
    'trades', (select count(*) from public.trades where user_id = uid),
    'executions', (select count(*) from public.executions where user_id = uid));
end;
$$;

revoke all on function public.save_trades(jsonb) from public, anon;
revoke all on function public.restore_backup(jsonb) from public, anon;
grant execute on function public.save_trades(jsonb) to authenticated;
grant execute on function public.restore_backup(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Screenshot storage: private bucket, files live under <user_id>/<trade_id>/...
-- Images only, max 5 MB. Images are never stored inside the database.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('screenshots', 'screenshots', false, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "screenshots_read_own" on storage.objects for select to authenticated
  using (bucket_id = 'screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "screenshots_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "screenshots_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "screenshots_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
