# Architecture

## 1. The rule everything serves

> An order is Paid only when one successful Stellar transfer carries that order's reference into that order's account, in that order's exact asset, for that order's exact amount, and that transfer has not been counted before.

Three consequences shape the design:

1. **Detection is not verification.** Ingestion records what the ledger says. A separate, pure engine decides what it means.
2. **Status is derived.** Order status is computed from its recorded transfers. No endpoint sets it, so replaying the ledger gives the same answer.
3. **The database enforces the rule too.** A foreign key makes a wrongly paid order unstorable even if the engine has a bug ([data model](DATA-MODEL.md)).

## 2. System

```mermaid
flowchart LR
  M[Merchant] -->|HTTPS| W
  C[Customer] -->|reads instructions| W
  C -->|pays from own wallet| S[(Stellar Testnet)]
  subgraph Settlr
    W[api: NestJS<br/>+ web: Next.js]
    K[worker: sync loop]
    E[verification engine<br/>pure functions]
    D[(Postgres)]
    W --- D
    K --- D
    K --> E
    W -. "check now" .-> K2[syncAccount] --> E
  end
  S --> H[Horizon Testnet]
  H -->|payments, memo, result| K
  H --> K2
```

| Part | Job | Must never |
|---|---|---|
| **api** | Login, orders, review, reports, CSV, pay data | Write order status, or call a transfer verified |
| **web** | Dashboard and pay page. Talks only to the API | Touch the database |
| **worker** | Poll Horizon, record, run the engine, advance cursors | Run as two copies at once |
| **engine** | `evaluate(transfer, order, context) → outcome + checks` and `deriveStatus(order, transfers, resolutions)` | Do I/O, read the clock, use floating point |
| **ChainSource** | The only module that knows Horizon exists | Leak Horizon shapes to the engine |
| **Postgres** | Source of truth and last line of defence | Be bypassed by in-memory state |

`syncAccount()` is one function with two callers: the worker loop, and a rate-limited "Check now" button. Both take the same row lock, so they cannot collide.

### Repository

```
apps/backend/
  migrations/           SQL. The source of truth for the database
  src/engine/           evaluate, derive, money, reference. Pure: no database, network or clock
  src/chain/            ChainSource interface, Horizon client, record parser
  src/sync/             syncAccount, reset detection, polling schedule
  src/worker/           the polling loop, one copy only
  src/modules/          auth, accounts, orders, pay, transactions, review, reports, health
  src/main.ts           API process        src/worker.ts   worker process
  scripts/              dev-db, evidence-run
  test/                 unit, integration (real Postgres), live
apps/web/               landing page, dashboard and pay page (Next.js)
  src/lib/words.ts      every label, verdict and explanation a person reads
  src/components/       shell, board, charts, payment, review actions
  art/landscape.html    source that renders public/scene.webp and grass.webp (original art, no stock images)
```

The API and the worker are two processes from one NestJS codebase. The API never evaluates a payment except through `syncAccount`. Routes: [API](API.md).

## 3. Payment lifecycle

```mermaid
sequenceDiagram
  participant M as Merchant
  participant W as Web
  participant C as Customer
  participant L as Stellar
  participant K as Worker
  participant P as Postgres
  M->>W: create order (account, asset, amount)
  W->>W: account exists? trustline for asset?
  W->>P: order PENDING + order ID + reference + pay token
  M->>C: pay link
  C->>L: payment with memo STL-XXXXXXXXX
  K->>L: payments after cursor (include_failed, join=transactions)
  K->>K: fetch the whole transaction if it has more than one operation
  K->>P: BEGIN, lock account row, check cursor unchanged
  K->>P: insert transaction and transfers (conflict: do nothing)
  K->>K: evaluate, then derive status
  K->>P: verification result, order status, new cursor, COMMIT
  W-->>M: Paid, with hash and Explorer link
```

### Sync, precisely

1. Read the cursor. Fetch from Horizon **outside** any database transaction (pages were measured at 2.5 to 4 seconds).
2. For each transaction with `operation_count > 1`, fetch all its payments, so one transaction is never judged from half of it because a page boundary split it.
3. Open a transaction. Lock the `receiving_accounts` row. If the cursor moved, discard and stop.
4. Insert. Uniqueness on `(tx_hash, op_index, sub_index)` makes repeats harmless.
5. Evaluate only newly inserted transfers, in ledger order. Lock affected orders. Derive status.
6. Advance the cursor and commit, all together.

Reads are at-least-once and writes are idempotent, so each transfer takes effect once. A crash anywhere replays safely.

**Poison records.** Memos are bytes chosen by strangers. A record that cannot be parsed is saved to `ingest_errors`, shown on the dashboard, and passed over, so it neither blocks the cursor nor disappears. Network and database errors are different: they stop the pass and retry.

### Scheduling

| Account | Interval | Cost |
|---|---|---|
| Has a pending or review order | 10 s | 360 requests/h |
| Idle | 5 min | 12 requests/h |

Horizon's documented default is 3,600 requests per hour per IP. The scheduler caps itself at 2,400 and stretches intervals rather than exceed it. On a 429 it backs off with jitter. The API keeps a separate 600. The worker's budget supports roughly **six busy accounts**. A busy account has an open order that is under a week old or not yet due; older ones are polled at the idle rate. Past that, switch to one network-wide payments feed: 5,000 records took 34 minutes on 29 Nov 2026 (about 2.4 per second), so one request every 10 seconds covers every merchant at a flat 360 requests/h.

Expected delay from ledger close to dashboard: about 15 seconds. Target: under 30. Measured on live Testnet: 2 to 12 seconds on accounts with open orders. An account with none is polled every 5 minutes, so a payment sent there by mistake can take that long to appear.

## 4. Testnet resets

A reset is the failure most likely to look like success. Verified on 29 Nov 2026: Horizon answers a cursor beyond the latest ledger with **HTTP 200 and an empty list**. After a reset every stored cursor is "in the future", so a naive worker reports healthy and sees nothing. Operation IDs also restart, so they cannot be identity keys.

- Each pass compares the latest ledger with the last one seen, and the hash of a stored checkpoint ledger with Horizon's answer.
- On mismatch, stop syncing and show a blocking banner. Never continue silently.
- `epoch-start` opens a new network epoch. Old orders stay readable and are labelled; merchants re-add their accounts.
- Identity is the transaction hash plus operation index, never the operation ID.
- Full transaction JSON and result XDR are stored, so the record outlives the network.

## 5. Screens

| Screen | Contents |
|---|---|
| Overview | Per asset: expected, verified, outstanding. Counts: Pending, Paid, Needs review, unmatched. Last sync time and worker health |
| Orders | Search (order ID, reference, label, hash), filter (status, asset, account, date, overdue), CSV |
| New order | Account, asset, amount, optional label and due date. Blocks if the account has no trustline |
| Order detail | Expected vs received, a plain verdict ("Paid in full" or "Do not release yet"), every linked transfer with its check list, a View proof link, pay link, history |
| Transactions | All recorded transfers: matched, unmatched, failed. Same filters, CSV |
| Review | Open exceptions by reason, with link, dismiss, or close (note required) |
| Reconciliation | Summary by period and asset, and the balance check in section 6 |
| Accounts | Receiving accounts, trustlines, sync state |
| Pay page (public) | Amount, asset **with issuer**, address, memo. Copy buttons, SEP-7 QR, warning that the memo is required, live status |

The pay page is not in the brief. It is included because a missing memo is the most likely cause of unmatched payments: 191 of 200 recent Testnet transactions carried none. It is read-only and uses a random token. It must not use the reference, which is public on the ledger and would let anyone open the order.

The browser refreshes every 5 seconds while visible. WebSockets add a failure mode for no benefit at a 15-second pipeline.

## 6. Reporting

Figures come only from `transfers`, `verification_results` and `orders`. Never summed across assets.

Every successful incoming transfer falls in exactly one bucket, so for each account and asset:

```
received = verified + underpaid + overpaid + wrong_asset + wrong_account + duplicate
         + multiple + after_cancellation + unmatched + unsupported
```

The Reconciliation screen prints both sides. A mismatch is a bug and shows as an error. Merchant decisions ("closed", "dismissed") appear on their own line and never inside Verified.

`verified` counts orders; `overpaid` shows the whole transfer and the difference. Failed transfers are listed and contribute zero.

## 7. Security

| Threat | Control |
|---|---|
| Look-alike asset (three different USDC issuers appeared in 34 minutes of Testnet traffic) | Compare code **and** issuer. Show the issuer on the pay page |
| Failed payment treated as income | Failed records appear in the recipient's feed with a full amount. `successful` is checked first, and by the database |
| Same payment counted twice | Transfer uniqueness, unique `paid_transfer_id`, one verified transfer per order |
| Merchant reads another's data | `merchantId` is the first argument of every query, from the session only. Tests try every route as the wrong merchant, expecting 404 |
| Merchant pastes a secret key | `S…` rejected in the browser and server, never logged or echoed. `M…` and `C…` also rejected |
| Someone copies a public reference and sends dust | Order shows Needs review, and a later correct payment still makes it Paid. Merchant can dismiss the dust |
| Hostile memo | Stored as bytes, parsed strictly, rendered as text, CSV cells starting `= + - @` escaped |
| Pointed at Mainnet | Passphrase checked at start; process exits on mismatch. Database accepts only `testnet` |
| Guessing pay links | 128-bit random token, rate-limited |

Login is email and password through Better Auth. No Stellar key is stored on the server.

## 8. Deployment

One server: Caddy → web, API and worker as systemd services with memory limits and their own user, Postgres in Docker bound to localhost. Builds happen on the developer's machine, because the server is small: `deploy/deploy.sh`.

- Exactly one worker, enforced by a Postgres advisory lock.
- `/api/health` fails if any account has missed three of its polling intervals, which catches a live process doing nothing.
- Nightly `pg_dump`, kept seven days on the server (`deploy/backup.sh`). Copy it elsewhere if the data matters.
- Local setup is in the [README](../README.md). It works with or without Docker.

## 9. What Settlr cannot see

Stated so nobody assumes otherwise:

- Payments to an address it is not watching, even with a valid reference.
- Submissions rejected before reaching a ledger. They have no on-ledger record. Only failures included in a ledger are shown.
- Claimable balances, pool withdrawals and trades: they credit an account but are not in the payments feed.
- Who a payer is. Settlr knows an address, not a person.
- Whether a merchant controls the address they entered ([D-07](DECISIONS.md)).
- Anything independent of Horizon. A wrong Horizon gives wrong results. Evidence hashes are therefore also checked against Stellar RPC.
