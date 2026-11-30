# Transaction verification and matching

## 1. Unit of evaluation: the transfer

The brief says "transaction", but one Stellar transaction can hold up to 100 operations and pay the same account several times (14 such cases appeared in a short Testnet sample on 29 Nov 2026). Hash alone is therefore too coarse a key. Settlr counts **transfers**:

```
identity = (tx_hash, op_index, sub_index)
op_index = operation TOID & 0xFFF      (1-based position in the transaction)
sub_index = position in asset_balance_changes for contract calls, otherwise 0
```

The stored hash is the one Horizon reports. For a fee-bumped transaction that is the **outer** hash.

## 2. What is read

`GET /accounts/{address}/payments?cursor=…&order=asc&limit=200&include_failed=true&join=transactions`

| Record type | Treatment |
|---|---|
| `payment`, `path_payment_strict_send`, `path_payment_strict_receive` | Can verify. `amount` and `asset_*` are what the destination received |
| `create_account` | Recorded as `unsupported_type`, amount = `starting_balance` |
| `account_merge` | Recorded as `unsupported_type`. Horizon's record has **no amount**; take it from the `account_credited` effect |
| `invoke_host_function` | One transfer per balance change crediting the account; `unsupported_type`. None of 1,654 sampled contract calls carried a memo, so there is nothing to match on |
| Outgoing, or sender equals receiver | Skipped. Not income |

Polling starts at the account's latest record when it is registered, so older history does not flood the unmatched list.

Cursor: the last record on the page, including skipped ones.

## 3. Reference

`STL-` + 8 random Crockford base32 characters + 1 check character, for example `STL-7K3QM9XW4`. 13 bytes, inside the 28-byte text memo. About 1.1 trillion values, and unique in the database. The check character is Luhn mod 32 over the body (alphabet `0-9A-HJKMNP-TV-Z`), which catches every single wrong character and nearly all adjacent swaps.

It travels as a **text memo**, matched in two steps:

1. Exact.
2. Normalised: trim, uppercase, remove spaces and hyphens after the prefix, `O→0`, `I→1`, `L→1` in the body. The check character must then pass. Whitespace-padded memos do occur on Testnet.

The method is stored. There is **no fuzzy matching**: a near miss is offered as a suggestion in Review and never applied. Hash, return and ID memos and muxed IDs never match.

The reference is public once paid. It identifies an order and authorises nothing.

## 4. Amounts and assets

- Decimal strings parse straight to `bigint` stroops (7 places). More than 7 places is an error. No `Number` anywhere, enforced by lint.
- Equality is exact. There is no tolerance: one stroop short is underpaid.
- Asset key is `XLM` or `CODE:ISSUER`, case-sensitive. The same code from another issuer is a different asset.

## 5. Checks

Every check is run and stored, even after one fails, so a merchant sees the full picture.

| # | Check | Passes when |
|---|---|---|
| 1 | `tx_successful` | Transaction `successful` is true |
| 2 | `type_supported` | One of the three payment types |
| 3 | `reference_found` | Memo resolves to one of **this merchant's** orders |
| 4 | `account_match` | Destination equals the address saved on the order |
| 5 | `single_transfer` | The transaction has exactly one transfer into this account |
| 6 | `order_open` | Not cancelled when the ledger closed |
| 7 | `asset_match` | Asset keys equal |
| 8 | `not_already_paid` | The order has no verified transfer |
| 9 | `amount_match` | Stroops equal |

Checks that need an order are recorded as `not_applicable` when none was found.

### Outcome: first failing row wins

| Outcome | Failed check | Linked to order | Counts as received |
|---|---|---|---|
| `failed` | 1 | Yes, as an attempt, if the reference resolves | **No** |
| `unsupported_type` | 2 | If the reference resolves | Yes |
| `unmatched` | 3 | No | Yes |
| `wrong_account` | 4 | Yes | Yes |
| `multiple_transfers` | 5 | Yes | Yes |
| `order_cancelled` | 6 | Yes | Yes |
| `wrong_asset` | 7 | Yes | Yes |
| `duplicate_payment` | 8 | Yes | Yes |
| `underpaid` / `overpaid` | 9 | Yes | Yes |
| `verified` | none | Yes | Yes |

A reference belonging to a **different** merchant gives `unmatched`, with no hint that the order exists.

## 6. Order status

```
deriveStatus(order, transfers, resolutions):
  any linked transfer is verified                        -> paid
  order.cancelled_at is set                              -> cancelled
  any linked successful transfer that is not dismissed   -> needs_review
  otherwise                                              -> pending
```

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> paid: verified transfer
  pending --> needs_review: exception transfer
  needs_review --> paid: later verified transfer
  needs_review --> pending: exceptions dismissed
  pending --> cancelled: merchant cancels
  cancelled --> paid: payment closed before the cancellation
  paid --> [*]
```

- **Paid never reverts.** A later extra payment is `duplicate_payment`: it opens an exception and the order stays Paid with a badge.
- **Failed transfers never change status.**
- **Overdue** is a label on a pending order past its due date, not a status, so a late correct payment needs no special case.
- **Cancel** is offered only for pending orders and runs a sync first.

## 7. Cases the brief leaves open

| Situation | Result | Why |
|---|---|---|
| 6 of 10 paid, then 4 | Both `underpaid`, order in review, screen shows 10 of 10 received | Split payments are out of scope. Adding them up automatically would be one |
| 6 of 10, then exactly 10 | Paid by the second; the first stays an open exception | One transfer met every check; the 6 is still owed an answer |
| 10 sent twice | First verified, second `duplicate_payment` | |
| 5 + 5 in one transaction | `multiple_transfers` | Ambiguous, so a person looks |
| Right amount, no memo | `unmatched`; orders with the same amount are suggested | Two customers may owe the same amount. Guessing credits the wrong one |
| Right memo, wrong account of the same merchant | `wrong_account`, order in review | Money arrived, but not where intended |
| Right memo, unwatched account | Invisible | Section 9 of [Architecture](ARCHITECTURE.md) |
| Path payment, customer sends XLM and merchant receives exact USDC | `verified` | The received asset and amount are what matter |
| Fee-bumped payment | `verified`, outer hash stored | |
| Merchant tops up their own account from another wallet | `unmatched`; dismiss | Cannot be told apart from a customer's payment |

## 8. What a merchant may do in Review

| Action | Effect | Never |
|---|---|---|
| Link | Attaches an unmatched transfer to an order as an exception | Makes the order Paid |
| Dismiss | Removes an exception from the queue | Removes it from received totals |
| Close with exception | Order leaves the open queue; status stays `needs_review` | Counts as verified |
| Reopen | Undoes the above | |

Each needs a note and is recorded with who and when. Nothing here can produce Paid, because the brief requires summaries based on verification and not on manual confirmation.

## 9. Audit

Each evaluation appends to `verification_results` with the engine version and all nine checks. Outcomes are not edited in place by normal operation. If rules change, a re-verify command appends new results and prints every order whose status would differ before applying anything.
