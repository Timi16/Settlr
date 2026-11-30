# Data model

DDL: [0001_init.sql](../apps/backend/migrations/0001_init.sql). Proof: [schema.test.ts](../apps/backend/test/integration/schema.test.ts), run against real Postgres.

```mermaid
erDiagram
  merchants ||--o{ receiving_accounts : owns
  merchants ||--o{ orders : creates
  network_epochs ||--o{ receiving_accounts : scopes
  receiving_accounts ||--o{ orders : "paid into"
  receiving_accounts ||--o{ transfers : receives
  receiving_accounts ||--o{ ingest_errors : logs
  transactions ||--|{ transfers : contains
  orders |o--o{ transfers : "linked to"
  orders |o--o| transfers : "paid by"
  transfers ||--o{ verification_results : "judged by"
  transfers |o--o{ resolutions : about
  orders |o--o{ resolutions : about
```

| Table | Holds |
|---|---|
| `merchants` | One per user login. Auth tables belong to Better Auth |
| `network_epochs` | One Testnet lifetime, with a checkpoint ledger hash for reset detection |
| `receiving_accounts` | Watched address, cursor, last sync and error |
| `orders` | Expected payment. Address, asset and amount are copied in at creation, so changing settings later cannot alter an existing order |
| `transactions` | Ledger facts: hash, success, memo, result XDR, raw JSON |
| `transfers` | One credit to one account, its outcome and linked order |
| `verification_results` | Append-only check records |
| `resolutions` | Append-only merchant decisions |
| `ingest_errors` | Records that could not be parsed |

## The central constraint

```sql
foreign key (paid_transfer_id, id, paid_outcome, receiving_account_id, asset_key, amount_stroops)
references transfers (id, order_id, outcome, receiving_account_id, asset_key, amount_stroops)
```

with `paid_outcome` restricted to `'verified'`, and `status = 'paid'` allowed only when `paid_transfer_id` is set. Postgres itself therefore refuses a paid order unless a verified transfer, linked to that order, landed in its account, in its asset, for its exact amount. It also makes those fields immutable once paid.

It cannot check that the memo resolved correctly or that Horizon told the truth. Those rest on the engine and its tests.

## What the database refuses

Each line is a test, and each test checks that the refusal came from the intended rule:

- Paid with no transfer, an underpaid transfer, another order's transfer, or a null outcome (the usual way around a composite key);
- Paid by a transfer mislabelled `verified` whose amount, asset or account differs from the order;
- a failed transaction recorded as verified or as successful;
- a repeated transfer, or a second verified transfer for one order;
- changing an order's terms, or a transfer's facts or verdict, and deleting a transfer that paid an order;
- changing or deleting `transactions`, `verification_results` or `resolutions`;
- duplicate order IDs and references, secret keys, muxed and contract addresses, and any network but Testnet;
- one address watched by two merchants, or an order on another merchant's account.

A memo containing a NUL byte is stored safely. Postgres rejects NUL in `text` and `jsonb`, so without this a stranger could stop a merchant's sync with one payment.

## Conventions

- Amounts are `bigint` stroops; the API sends decimal strings.
- `asset_key` is one non-null text column. A nullable issuer would let the composite key be skipped.
- `raw` is `json`, not `jsonb`, for the NUL reason above.
- Triggers, not application code, make the three record tables append-only.
- An account can be archived only when it has no pending or in-review orders, since archiving stops watching it. Adding the address again resumes from its old cursor.
