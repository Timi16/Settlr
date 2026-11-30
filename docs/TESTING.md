# Testing and evidence

## 1. Layers

| Layer | Covers | Tool |
|---|---|---|
| Unit | Money parsing, reference and check character, each check, outcome order, `deriveStatus` | Vitest |
| Property | Any order or repetition of pages gives the same result; every transfer is in exactly one bucket; no sequence yields Paid without a verified transfer | Vitest, fast-check |
| Schema | Constraints and triggers, and that Drizzle matches the database | Vitest, real Postgres |
| Integration | Sync and the whole HTTP API, on an in-memory ledger and real Postgres | Vitest, Supertest, embedded Postgres |
| Contract | Live Horizon still returns the fields we read | Daily CI job, not a merge gate |
| End to end | 24 steps in a real browser on real Testnet payments, with a stand-in wallet that signs with a real key | `pnpm journey` |

Integration tests must include: crash between insert and commit; two syncs at once; a transaction split across pages; 429 and 5xx; NUL memo; reset (future cursor returning an empty list); cross-merchant access to every route.

## 2. Evidence run

`pnpm evidence:run` creates wallets, performs every scenario through the real app, checks results, and writes `docs/EVIDENCE.md` plus raw JSON to `evidence/`. Each hash is fetched from **both Horizon and Stellar RPC**. Secret keys stay in a git-ignored file.

Wallets: merchants M1 and M2; payers P1, P2, P3; issuer I. The tests use XLM and a test asset from I. Circle USDC appears in one manual case because its faucet is limited to one request a day.

| # | Scenario | Wallet | Expected transfer | Expected order |
|---|---|---|---|---|
| E1 | Exact XLM | P1 → M1 | `verified` | Paid |
| E2 | Exact issued asset | P2 → M1 | `verified` | Paid |
| E3 | Exact, to a second merchant | P3 → M2 | `verified` | Paid |
| E4 | Path payment delivering the exact amount | P2 → M1 | `verified` | Paid |
| E5 | Underpaid by 1 stroop | P1 → M1 | `underpaid` | Needs review |
| E6 | Overpaid | P2 → M1 | `overpaid` | Needs review |
| E7 | Look-alike "USDC" from issuer I | P3 → M1 | `wrong_asset` | Needs review |
| E8 | No memo | P1 → M1 | `unmatched` | Pending |
| E9 | Unknown reference | P3 → M1 | `unmatched` | Pending |
| E10 | Sends more than it holds; fails **in a ledger** | P3 → M1 | `failed` | Pending |
| E11 | Pays E1's order again | P1 → M1 | `duplicate_payment` | Stays Paid |
| E12 | Same reference, two operations, one transaction | P2 → M1 | `multiple_transfers` | Needs review |
| E13 | M1 order reference sent to M1's second account | P1 → M1b | `wrong_account` | Needs review |
| E14 | Replay: reset the cursor and sync twice | none | No new rows | Unchanged |
| E15 | Underpaid, then correct payment | P2 → M1 | `underpaid`, `verified` | Paid, exception open |
| E16 | Reference inside a hash memo | P3 → M1 | `unmatched` | Pending |
| E17 | Fee paid by another wallet (fee bump) | P1 → M1 | `verified` | Paid |

The brief asks for five hashes. This yields at least 16 across five or more wallets. E4 needs a path, so the script first posts an offer from I. E10 must be submitted so that it reaches a ledger: build it directly, since client-side checks would block it and a rejected submission has no hash to verify.

**E14 proves deduplication.** It is covered by automated tests, and was also run by hand on 29 Nov 2026 by rewinding the cursors of the live evidence run. E11 is a different thing: a second, real payment.

## 3. Keeping evidence valid

Explorer links stop working at the next Testnet reset. So:

1. Run the evidence **as close to submission as practical**, after checking for a reset announcement.
2. Commit the raw transaction JSON, result XDR and ledger for each hash.
3. Screenshot each Explorer page and keep it beside the JSON.
4. If a reset occurs, re-run: one command gives a new set.

Explorer format (checked, HTTP 200): `https://stellar.expert/explorer/testnet/tx/{hash}`

## 4. Recorded demo

Sign in → add account → create order → open pay page → pay → Paid within 30 s → open the hash on the Explorer → underpay another → review → failed payment stays Pending → reconciliation balances → CSV export. Aim for under 5 minutes, unedited between payment and Paid.
