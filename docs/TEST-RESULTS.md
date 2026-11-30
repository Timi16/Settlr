# Test results

Run on 30 November 2026.

| Suite | Result | Output |
|---|---|---|
| Backend: unit, property and integration, on real Postgres | 220 of 220 pass | [backend.txt](test-results/backend.txt) |
| Live Horizon format | 2 of 2 pass | [live.txt](test-results/live.txt) |
| Web | 15 of 15 pass | [web.txt](test-results/web.txt) |
| Whole journey in a real browser, **on https://usesettlr.xyz**, real Testnet payments | 24 of 24 steps | [journey-production.txt](test-results/journey-production.txt) |
| Evidence scenarios, **on https://usesettlr.xyz** | 17 of 17 as expected | [EVIDENCE.md](EVIDENCE.md) |

## By scenario

| Scenario | On Testnet | Automated tests |
|---|---|---|
| Successful payment | [E1](https://stellar.expert/explorer/testnet/tx/7774981f8a81b47973f5edaa3746b3ba76d353c74c5244462428a079b4c194e6), [E2](https://stellar.expert/explorer/testnet/tx/15c8adcd895f9b616f607836994bebc4f73e951f9dae9421c103ddb9d219b931), [E3](https://stellar.expert/explorer/testnet/tx/9b19296202cd673a8f1d794d0c30d5f7e84a929e59c3e8f9879162f47c2b889e), [E4](https://stellar.expert/explorer/testnet/tx/b46cf9c34225b32e00a385e52e0429dbe2ff22d931a2265e805fd94095369a17) (path payment), [E17](https://stellar.expert/explorer/testnet/tx/e2156ce66c6b477e38025152acd9b57fbb56d5a77cf33604bfa2f2fceb202f31) (fee paid by another wallet) | "marks an exact payment Paid and keeps its hash" |
| Failed transaction | [E10](https://stellar.expert/explorer/testnet/tx/b8fbd4d6ca205be2ef1900712dd03bcb1d06ee7cefeb0fc958020134e05fa2bc): exact amount and reference, failed in a ledger, order stays Pending | "a failed payment changes nothing, even for the exact amount" |
| Duplicate processing | Production replay, below | "replaying the whole feed adds nothing", "twenty syncs at once record each payment once", "a crash between writing and committing leaves nothing behind" |
| Same order paid twice | [E11](https://stellar.expert/explorer/testnet/tx/31984d9949b472220d73264a583a6b85ab93a2d8a741f80a61afab1da86effb4): order stays Paid, extra payment flagged | "a second payment keeps the order Paid and is flagged" |
| Unmatched | [E8](https://stellar.expert/explorer/testnet/tx/32b663a38aa6bb543d35ca2bdd785f523069cea368c25d90f2672c36bd9c5fb5) no memo, [E9](https://stellar.expert/explorer/testnet/tx/97bb025a54e52180282820dcb35ca9afcd836359c8dd9c54b1d461c09cc9c16f) unknown reference, [E16](https://stellar.expert/explorer/testnet/tx/31fc06970a99808db820d31f799e1b7988ee9da226d03fee291ccef9a0297332) reference in a hash memo | "is unmatched and the order stays pending" |
| Underpaid | [E5](https://stellar.expert/explorer/testnet/tx/ec89dd098e7121beec9107c209f42d135248b47b727d26c790ff0f9bfa944e4a): one stroop short. [E15a](https://stellar.expert/explorer/testnet/tx/f1eed545f6b854b939f6b632d3a62fd7b2e8d2d856d6de6a4831cbdee5b07e13) then [E15b](https://stellar.expert/explorer/testnet/tx/b5e07be7b59d9c07858c2658572feb7fe410542a723e78e5dd3720abe24fb64e): short, then paid exactly | "underpaid goes to review", "top-ups never add up to Paid" |
| Overpaid | [E6](https://stellar.expert/explorer/testnet/tx/20901b516893f272df6bb7a8c7d070ea9a75ebf59c1bb9b5aed1dc765eaaaaac) | "overpaid goes to review" |
| Wrong asset | [E7](https://stellar.expert/explorer/testnet/tx/293e608300bf363010b71a0804f0a0e998b51309756f5333c3fbd8efaaa3745d): look-alike USDC from another issuer | "a look-alike asset is wrong_asset" |
| Wrong account | [E13](https://stellar.expert/explorer/testnet/tx/836fd078b86a637d2a4b7958845ec8b0aadecf0278df65c1b2c9597d6740c737) | "the wrong account of the same merchant goes to review" |
| Several payments in one transaction | [E12](https://stellar.expert/explorer/testnet/tx/8ed1378062363fc556799b2d86a1325dad7ef376522d8cf696d7cb3747f062c3) | "two payments in one transaction are never guessed at" |

## Replay on production

Every watched account's position was rewound to before its first payment, so the worker read the whole history again:

| | Before | After |
|---|---|---|
| Payments recorded | 36 | 36 |
| Total, in stroops | 212,927,499,999 | 212,927,499,999 |
| Verification results | 36 | 36 |
| Orders paid / in review / pending | 9 / 13 / 9 | 9 / 13 / 9 |

## Would the tests notice a bug?

On 29 November, 18 faults were planted on purpose in the engine, sync and access rules. 17 were caught. The last exposed a missing test, which was added and confirmed to catch it.

## Not tested

A long unattended run, many merchants at once, and the real Freighter extension.
