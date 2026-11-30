# Plan

## 1. Build order

The risky part comes first: the engine and sync are proven on live Testnet before any dashboard exists. Sizes are working days for one developer and are estimates.

| Phase | Work | Done when | Days |
|---|---|---|---|
| 0 | Repo, CI, Docker Postgres, migrations | All schema checks pass against migrations | 1 |
| 1 | Money, reference, engine | Unit and property tests pass; every row of the outcome table has a test | 2 |
| 2 | ChainSource, normaliser, recorded fixtures of each type | Live contract test passes | 1.5 |
| 3 | Sync, scheduler, reset detection, worker | Integration list passes; **an order turns Paid from a real Testnet payment** | 2.5 |
| 4 | Auth, accounts, orders, pay page | Full flow in a browser | 2.5 |
| 5 | Transactions, review, reconciliation, CSV | Balance identity holds on evidence data | 2.5 |
| 6 | Deploy, health, backups | Public URL survives killing the worker | 1 |
| 7 | Evidence run, video, screenshots, docs | E1 to E16 pass on the deployed app | 1.5 |

About 14.5 days.

**Cut first if late:** Freighter pay button (optional, not scheduled), close/reopen actions, CSV for transactions, the wide-feed optimisation. **Never cut:** property tests, reset detection, E10, E14.

**Status, 29 Nov 2026:** the backend parts of Phases 0 to 5 are built and tested, and the evidence scenarios pass against a local deployment ([evidence](EVIDENCE.md)). On 30 Nov the landing page, dashboard and pay page were built and reviewed. On 30 Nov it was deployed to https://usesettlr.xyz, the evidence was run there, and the demonstration recorded. Remaining: CI.

## 2. Risks

| Risk | Likelihood | Effect | Response |
|---|---|---|---|
| Testnet reset before or during review | Medium | All hashes and wallets vanish | [Keeping evidence valid](TESTING.md) |
| Silent stall after a reset | Certain after any reset | Looks healthy, sees nothing | Checkpoint hash and stale-sync health check |
| Payer omits memo | High | Unmatched payments | Pay page, warnings, review suggestions |
| Horizon slow or limited (2.5 to 4 s per page measured) | Medium | Delay | Request budget, backoff, no fetch inside a DB transaction |
| SEP-7 not handled by a wallet (Testnet support unconfirmed) | Medium | QR fails for some | Copy buttons are primary; test Freighter and Lobstr in Phase 4 |
| Circle faucet limit | Medium | No USDC for a demo | Own issued asset; request USDC early |
| Better Auth and Drizzle versions drift | Low | Rework | Pin exact versions |

## 3. Requirement coverage

| Brief | Where |
|---|---|
| **1. Orders** | |
| Dashboard access | Auth, Phase 4 |
| Create orders; unique ID and reference | `orders.public_id`, `orders.reference`, Phase 4 |
| Asset, amount, receiving account | Order form; copied to the order |
| Details and transaction history | Order detail |
| Pending, Paid, review | [Verification, section 6](VERIFICATION.md) |
| Search, filter, summaries | Orders, Overview |
| Unpaid orders and unmatched transactions | Overdue and unmatched filters |
| **2. Engine** | |
| Retrieve data, monitor account | Sync, Phases 2 and 3 |
| Success, account, asset, amount | Checks 1, 4, 7, 9 |
| Match to reference | Check 3 |
| Automatic update; store hash | `deriveStatus`; `paid_transfer_id` → `tx_hash` |
| No double counting | Transfer key; check 8; E14 |
| Unmatched; under, over, incorrect | Outcome table |
| Records of results | `verification_results` |
| Failed never Paid | Check 1 and database; E10 |
| Detection alone never Paid | Central constraint |
| **3. Reporting** | |
| All listed fields, Explorer links | Order detail, Transactions, CSV |
| Order-to-transaction relationship | Order detail |
| Summaries from verification only | [Architecture, section 6](ARCHITECTURE.md), D-06 |
| **4. Delivery** | |
| Demonstrations, 5+ hashes, several wallets | E1 to E16 |
| Public repo, deployment, demo, video | Phases 6 and 7 |
| Technical documentation | These documents |
| Test results | CI report and `EVIDENCE.md` |

Out of scope stays out: Mainnet, fiat, custody, refunds, split payments, subscriptions, multi-chain, native apps.

## 4. Questions for the owner

Defaults apply unless answered.

| # | Question | Default |
|---|---|---|
| 1 | Submission date? | Evidence runs in the final two days |
| 2 | Deploy to the existing VPS, and on which domain? | Yes, a new subdomain |
| 3 | May the repo be public from the start? | Public from Phase 0; secrets never committed |
| 4 | Does the reviewer need their own login? | Seeded demo merchant plus open sign-up |
| 5 | Is "closed with exception", never Paid, acceptable for settled underpayments? | Yes (D-06) |
