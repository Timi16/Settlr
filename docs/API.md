# API

Base path `/api`. JSON in and out. Amounts are decimal strings with 7 places, times are ISO 8601.

Login is a Better Auth session cookie. Every route needs it except those marked public. The merchant always comes from the session, so another merchant's records answer **404**.

Errors: `{"error": {"code": "no_trustline", "message": "…"}}`. `code` is stable.

| Route | Does |
|---|---|
| `POST /auth/sign-up/email`, `/auth/sign-in/email`, `/auth/sign-out` | Public. Better Auth; send an `Origin` header equal to `APP_URL` |
| `GET /me`, `PATCH /me` `{businessName}` | Merchant profile |
| `POST /auth/change-password`, `/auth/revoke-other-sessions` | Better Auth |
| `GET /accounts` | Receiving accounts and sync state |
| `POST /accounts` `{address, label}` | Start watching an address |
| `GET /accounts/:id/assets` | Assets it can receive |
| `POST /accounts/:id/sync` | Check now. 6 per minute |
| `POST /accounts/:id/archive` | Stop watching |
| `GET /orders` | `q`, `status`, `view` (overdue, attention, closed), `assetKey`, `accountId`, `from`, `to`, `page`, `pageSize` |
| `POST /orders` `{accountId, assetKey, amount, label?, dueAt?}` | Create. `assetKey` is `XLM` or `CODE:ISSUER`. Send an `Idempotency-Key` (UUID) so a repeat cannot create it twice |
| `GET /orders/:id` | Detail, transactions, history |
| `POST /orders/:id/cancel`, `/close`, `/reopen` `{note}` | Merchant decisions. None sets Paid |
| `GET /transactions` | `q`, `group` (matched, unmatched, failed, review), `outcome`, `assetKey`, `accountId`, `orderId`, `from`, `to`, paging |
| `GET /transactions/:id` | Detail with all nine checks |
| `GET /transactions/:id/proof`, `GET /pay/:token/proof` | Redirect to the public record |
| `GET /reports/activity` | `unit` (day, hour), `n`, `tz`. Payments over time |
| `GET /transactions/:id/suggestions` | Orders an unmatched transfer may belong to |
| `POST /transactions/:id/link` `{orderId, note}`, `/dismiss`, `/reopen` `{note}` | Merchant decisions. None sets Paid |
| `GET /reports/overview` | Counts, sync state, totals per asset |
| `GET /reports/reconciliation` | `from`, `to`. Totals per asset, with `balances` checks |
| `GET /exports/orders.csv`, `/exports/transactions.csv` | Same filters as the lists, up to 10,000 rows |
| `GET /pay/:token` | Public. Payment instructions and live status |
| `POST /pay/:token/transaction` `{from}` | Public. The exact payment for this order, unsigned |
| `POST /pay/:token/submit` `{xdr}` | Public. Relays that payment once signed, and nothing else. Being accepted is not being Paid |
| `GET /health` | Public. 503 when payments are not being watched |

`receivedAmount` on a failed transaction is zero. What it tried to send is `attemptedAmount`.
