-- ---- Login (owned by Better Auth) ----
create table auth_users (
  id text primary key, name text not null, email text not null unique,
  email_verified boolean not null default false, image text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table auth_sessions (
  id text primary key, expires_at timestamptz not null, token text not null unique,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  ip_address text, user_agent text,
  user_id text not null references auth_users(id) on delete cascade);
create index auth_sessions_user_idx on auth_sessions (user_id);
create table auth_accounts (
  id text primary key, account_id text not null, provider_id text not null,
  user_id text not null references auth_users(id) on delete cascade,
  access_token text, refresh_token text, id_token text,
  access_token_expires_at timestamptz, refresh_token_expires_at timestamptz,
  scope text, password text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index auth_accounts_user_idx on auth_accounts (user_id);
create table auth_verifications (
  id text primary key, identifier text not null, value text not null, expires_at timestamptz not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index auth_verifications_identifier_idx on auth_verifications (identifier);

-- ---- Settlr ----
create type order_status as enum ('pending','paid','needs_review','cancelled');
create type transfer_outcome as enum ('verified','underpaid','overpaid','wrong_asset','wrong_account',
  'duplicate_payment','multiple_transfers','order_cancelled','unmatched','unsupported_type','failed');

create table merchants (
  id uuid primary key default gen_random_uuid(),
  user_id text not null unique references auth_users(id),
  business_name text not null,
  created_at timestamptz not null default now());

create table network_epochs (
  id int primary key generated always as identity,
  network text not null check (network = 'testnet'),
  started_at timestamptz not null default now(), ended_at timestamptz,
  check_ledger bigint not null, check_ledger_hash text not null,
  last_ledger bigint not null,
  reset_detected_at timestamptz, worker_seen_at timestamptz);
create unique index one_open_epoch on network_epochs (network) where ended_at is null;

create table receiving_accounts (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references merchants(id),
  epoch_id int not null references network_epochs(id),
  address text not null check (address ~ '^G[A-Z2-7]{55}$'),
  label text not null, archived_at timestamptz,
  cursor text not null check (cursor ~ '^[0-9]+$'),
  last_synced_at timestamptz, last_error text,
  created_at timestamptz not null default now(),
  unique (id, merchant_id),
  unique (merchant_id, epoch_id, address));
create unique index one_owner_per_address on receiving_accounts (epoch_id, address) where archived_at is null;

create table orders (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique check (public_id ~ '^ORD-[0-9A-HJKMNP-TV-Z]{10}$'),
  reference text not null unique check (reference ~ '^STL-[0-9A-HJKMNP-TV-Z]{9}$'),
  pay_token text not null unique,
  merchant_id uuid not null, receiving_account_id uuid not null,
  receiving_address text not null,
  asset_key text not null check (asset_key = 'XLM' or asset_key ~ '^[A-Za-z0-9]{1,12}:G[A-Z2-7]{55}$'),
  amount_stroops bigint not null check (amount_stroops > 0),
  label text, due_at timestamptz, cancelled_at timestamptz,
  closed_at timestamptz,          -- merchant closed the review; never changes status
  status order_status not null default 'pending',
  paid_transfer_id uuid unique,
  paid_outcome transfer_outcome check (paid_outcome = 'verified'),
  created_at timestamptz not null default now(),
  foreign key (receiving_account_id, merchant_id) references receiving_accounts(id, merchant_id),
  check ((status = 'paid') = (paid_transfer_id is not null)),
  check ((paid_transfer_id is null) = (paid_outcome is null)));
create index orders_list on orders (merchant_id, created_at desc);
create index orders_account on orders (receiving_account_id, status);

create table transactions (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  epoch_id int not null references network_epochs(id),
  ledger bigint not null, closed_at timestamptz not null, successful boolean not null,
  source_account text not null, operation_count int not null,
  memo_type text not null,
  memo text,            -- display copy; null when the bytes are not clean printable UTF-8
  memo_bytes text,      -- base64 exactly as Horizon returns it
  result_xdr text not null,
  raw json not null,    -- json, not jsonb: jsonb rejects \u0000, and memos are attacker-controlled
  fetched_at timestamptz not null default now(),
  unique (hash, successful));

create table transfers (
  id uuid primary key default gen_random_uuid(),
  tx_hash text not null, op_index int not null, sub_index int not null default 0,
  op_id bigint not null,          -- ledger order only; repeats after a Testnet reset, so never identity
  tx_successful boolean not null,
  receiving_account_id uuid not null references receiving_accounts(id),
  op_type text not null, from_address text,
  asset_key text not null check (asset_key = 'XLM' or asset_key ~ '^[A-Za-z0-9]{1,12}:G[A-Z2-7]{55}$'),
  amount_stroops bigint not null check (amount_stroops >= 0),
  order_id uuid references orders(id),
  outcome transfer_outcome not null,
  match_method text check (match_method in ('exact','normalized')),
  manual_order_id uuid references orders(id),   -- linked by the merchant; can never pay an order
  dismissed_at timestamptz,
  raw json not null, created_at timestamptz not null default now(),
  foreign key (tx_hash, tx_successful) references transactions(hash, successful),
  unique (tx_hash, op_index, sub_index),
  unique (id, order_id, outcome, receiving_account_id, asset_key, amount_stroops),
  check (outcome <> 'verified' or (tx_successful and order_id is not null and match_method is not null)),
  check (tx_successful = (outcome <> 'failed')),
  check (dismissed_at is null or outcome not in ('verified','failed')),
  check (manual_order_id is null or order_id is null));
create unique index one_verified_per_order on transfers (order_id) where outcome = 'verified';
create index transfers_account on transfers (receiving_account_id, op_id desc);
create index transfers_order on transfers (order_id);
create index transfers_manual_order on transfers (manual_order_id);

-- The central guarantee. An order can only be paid by a transfer that is verified, belongs to this
-- order, landed in this order's account, in this order's asset, for exactly this order's amount.
alter table orders add constraint paid_by_exact_verified_transfer
  foreign key (paid_transfer_id, id, paid_outcome, receiving_account_id, asset_key, amount_stroops)
  references transfers (id, order_id, outcome, receiving_account_id, asset_key, amount_stroops);

create table verification_results (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references transfers(id),
  engine_version text not null, outcome transfer_outcome not null,
  checks jsonb not null, evaluated_at timestamptz not null default now());
create index verification_results_transfer on verification_results (transfer_id);

create table resolutions (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references merchants(id),
  transfer_id uuid references transfers(id), order_id uuid references orders(id),
  action text not null check (action in ('linked','dismissed','closed_with_exception','reopened','cancelled')),
  note text not null check (length(note) > 0), actor text not null,
  created_at timestamptz not null default now(),
  check (transfer_id is not null or order_id is not null));
create index resolutions_order on resolutions (order_id);
create index resolutions_transfer on resolutions (transfer_id);

-- A record the parser cannot handle must not block the cursor, and must not vanish either.
create table ingest_errors (
  id uuid primary key default gen_random_uuid(),
  receiving_account_id uuid not null references receiving_accounts(id),
  paging_token text not null, raw_text text not null, error text not null,
  resolved_at timestamptz, created_at timestamptz not null default now(),
  unique (receiving_account_id, paging_token));

-- ---- Records that are never rewritten ----
create function forbid_change() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name; end $$;
create trigger append_only before update or delete on transactions for each row execute function forbid_change();
create trigger append_only before update or delete on verification_results for each row execute function forbid_change();
create trigger append_only before update or delete on resolutions for each row execute function forbid_change();

-- What an order asks for is fixed when it is created.
create function forbid_order_terms_change() returns trigger language plpgsql as $$
begin
  if (new.public_id, new.reference, new.merchant_id, new.receiving_account_id, new.receiving_address, new.asset_key, new.amount_stroops)
     is distinct from
     (old.public_id, old.reference, old.merchant_id, old.receiving_account_id, old.receiving_address, old.asset_key, old.amount_stroops)
  then raise exception 'order terms are fixed'; end if;
  return new;
end $$;
create trigger order_terms_fixed before update on orders for each row execute function forbid_order_terms_change();

-- What the ledger said about a transfer, and the verdict on it, are fixed too.
create function forbid_transfer_facts_change() returns trigger language plpgsql as $$
begin
  if (new.tx_hash, new.op_index, new.sub_index, new.receiving_account_id, new.asset_key, new.amount_stroops, new.order_id, new.outcome)
     is distinct from
     (old.tx_hash, old.op_index, old.sub_index, old.receiving_account_id, old.asset_key, old.amount_stroops, old.order_id, old.outcome)
  then raise exception 'transfer facts are fixed'; end if;
  return new;
end $$;
create trigger transfer_facts_fixed before update on transfers for each row execute function forbid_transfer_facts_change();
