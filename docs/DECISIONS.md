# Decisions

Facts marked † were checked against live Testnet or official documentation on 29 Nov 2026.

| # | Decision | Instead of | Cost accepted |
|---|---|---|---|
| D-01 | Horizon, behind a `ChainSource` interface | Stellar RPC | Horizon will be deprecated |
| D-02 | Poll with a stored cursor | Horizon streaming | About 10 s added delay |
| D-03 | Text memo as payment reference | Muxed accounts, unique amounts, an address per order | Payers can forget it |
| D-04 | Count transfers, not transactions | Hash-only deduplication | Slightly larger key |
| D-05 | Exact amount, no tolerance | Small tolerance | More reviews |
| D-06 | Status derived; no manual Paid | "Mark as paid" button | Some orders end as "closed with exception" |
| D-07 | Address ownership not proven; one merchant per address | Wallet signature | An address can be squatted |
| D-08 | Email and password login | Wallet login (SEP-10) | A password to manage |
| D-09 | NestJS API and worker, Next.js dashboard, Postgres | Everything in Next.js; serverless cron | Two apps and one server to run |
| D-10 | No smart contract | Soroban payment contract | None for this scope |
| D-11 | Correctness also enforced in the database | Application checks only | Less flexible schema |
| D-12 | Contract, merge and create-account credits never verify | Supporting all types | Those payers go to review |
| D-13 | Network epochs | Ignoring resets | Extra table and check |
| D-14 | Add a public pay page | Dashboard only | Small scope addition |
| D-16 | Build the wallet payment on the server | In the browser | Server relays one kind of transaction |
| D-15 | No "Testnet" and no transaction hash on screen | Showing both | Differs from the brief's display list |

### D-01 Horizon
Horizon alone gives payments by account, with failed ones included, joined to their memo, in one call. RPC keeps 7 days (120,960 ledgers†), has no account payment index, and its asset events cover successful transfers, so failed payments, which the brief requires us to show, would need a separate scan. SDF says Horizon is "nearing end-of-life" with no date published†, while still receiving protocol updates (Testnet runs protocol 30 on Horizon 30.0.1†). **Revisit** if a shutdown date appears. Only `src/lib/chain` would change.

### D-02 Polling
Streaming drops connections and needs a polling catch-up to be correct, so polling must exist anyway. Horizon counts each streamed update against the rate limit too†.

### D-03 Text memo
- *Muxed accounts* put the ID in the address, so it cannot be forgotten, but wallet support varies and the address looks unfamiliar.
- *Unique amounts* (10.0000137) collide, break exact pricing, and cannot distinguish underpayment.
- *An address per order* needs the server to hold keys and reserves. Custody is out of scope.

The pay page reduces the forgetting problem. Muxed IDs are the natural second method, since the `order → reference` lookup is isolated.

### D-04 Transfers
See [Verification, section 1](VERIFICATION.md). It also survives resets, where operation IDs repeat and hashes do not.

### D-05 Exact amount
Stellar fees are paid by the sender on top, so the full amount arrives and there is no legitimate reason for a small shortfall. A tolerance would be an invented rule.

### D-06 No manual Paid
The brief forbids summaries based on manual confirmation. If a Paid button existed, every Paid order would be in doubt.

### D-07 Ownership
Proving control needs a wallet signature (SEP-53), which adds a wallet dependency the brief does not ask for. The harm is limited: payments and references are public, and Settlr moves no money. The uniqueness rule prevents one transfer belonging to two merchants. **Required before any Mainnet use.**

### D-08 Login
Wallet login ties identity to one key, while merchants often receive to a cold address. No email is sent in v1: password resets use an operator command.

### D-09 Runtime
The owner chose NestJS for the backend. It suits the design: the API and the worker share modules, and Nest's application context gives the worker the same wiring with no HTTP server.

A 10-second loop does not fit serverless: frequent polling would keep a scale-to-zero database awake, and a 15-minute cron feels broken when a customer is waiting at a counter. Pinned: NestJS 12.6.3, stellar-sdk 17.4.0, Drizzle 0.45.4, Better Auth 1.7.29, Zod 4.6.7, Vitest 5.1.2. Migrations are plain SQL, because the central foreign key and the triggers are the design; a test keeps Drizzle's types in step.

### D-10 No contract
The brief is about ordinary payments from any wallet. A contract would require a custom payment flow, and contract calls carry no memo in practice (0 of 1,654†).

### D-11 Database enforcement
A false Paid means goods leave unpaid for. That one error is worth guarding twice.

### D-12 Unsupported types
They are recorded, totalled and reviewable, so money is never hidden. They lack a reliable reference or, for merges, an amount†.

### D-13 Resets
Official docs: 2 to 4 resets a year with at least two weeks' notice, and **none further scheduled for 2026†**. A search summary attributed a 16 December 2026 reset to a Fireblocks page; that could not be confirmed, and the official page disagrees. However, the current Testnet began on **17 December 2025†**, almost a year ago. Plan as if one could be announced at any time.

### D-14 Pay page
Without it the merchant dictates a 56-character address and a memo by hand.

### D-15 What the screens show
The owner asked for no "Testnet" wording and no transaction hashes in the interface. Each payment has a **View proof** link instead. It goes through `/api/transactions/:id/proof`, which redirects to the Explorer, so neither appears even on hover, and the API and CSV exports still carry the full hash and link. The brief lists hashes among what the dashboard displays, so a strict reviewer may ask for them: `ProofLink` in `apps/web/src/components/ui.tsx` is the one place to change. The pay page says "This is a test payment page. Do not send real money", because customers see nothing else that would tell them.

### D-16 Wallet payments
The pay page offers Freighter. The server builds the unsigned payment with the right amount, issuer and reference, the wallet signs it, and the server sends it. The reference cannot be forgotten, the browser needs no access to Horizon, and keys never leave the wallet. `isThisPayment` refuses to relay anything that differs from the order in any field. Relaying changes nothing about verification: the order becomes Paid only when the worker's checks pass.

## Sources
[Networks and resets](https://developers.stellar.org/docs/networks) · [Horizon and RPC status](https://developers.stellar.org/docs/data/apis) · [Horizon rate limits](https://developers.stellar.org/docs/data/apis/horizon/api-reference/structure/rate-limiting) · [Migration guide](https://developers.stellar.org/docs/data/apis/migrate-from-horizon-to-rpc) · [SEP-7](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0007.md) · [Circle Testnet USDC](https://developers.circle.com/stablecoins/quickstarts/setup-usdc-trustline-stellar) · live: `horizon-testnet.stellar.org`, `soroban-testnet.stellar.org`
