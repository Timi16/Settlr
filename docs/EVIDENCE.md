# Testnet evidence

Generated 2026-11-30T02:52:56.845Z by `pnpm evidence:run` against https://usesettlr.xyz, on live Stellar Testnet. Result: **17 of 17 scenarios as expected**.

Every hash was also fetched from Horizon and from Stellar RPC, and both agreed with Settlr on success or failure unless noted. Raw responses are in [evidence/](../evidence/). Explorer links stop working after the next Testnet reset.

| # | Scenario | Transfer outcome | Order status | Transaction | Seconds to record |
|---|---|---|---|---|---|
| E1 | Exact XLM | `verified` | paid | [7774981f8a…](https://stellar.expert/explorer/testnet/tx/7774981f8a81b47973f5edaa3746b3ba76d353c74c5244462428a079b4c194e6) | 6 |
| E2 | Exact issued asset | `verified` | paid | [15c8adcd89…](https://stellar.expert/explorer/testnet/tx/15c8adcd895f9b616f607836994bebc4f73e951f9dae9421c103ddb9d219b931) | 8 |
| E3 | Exact, second merchant | `verified` | paid | [9b19296202…](https://stellar.expert/explorer/testnet/tx/9b19296202cd673a8f1d794d0c30d5f7e84a929e59c3e8f9879162f47c2b889e) | 8 |
| E4 | Path payment: pays XLM, merchant gets exact SUSD | `verified` | paid | [b46cf9c342…](https://stellar.expert/explorer/testnet/tx/b46cf9c34225b32e00a385e52e0429dbe2ff22d931a2265e805fd94095369a17) | 8 |
| E5 | Underpaid by one stroop | `underpaid` | needs_review | [ec89dd098e…](https://stellar.expert/explorer/testnet/tx/ec89dd098e7121beec9107c209f42d135248b47b727d26c790ff0f9bfa944e4a) | 4 |
| E6 | Overpaid | `overpaid` | needs_review | [20901b5168…](https://stellar.expert/explorer/testnet/tx/20901b516893f272df6bb7a8c7d070ea9a75ebf59c1bb9b5aed1dc765eaaaaac) | 11 |
| E7 | Look-alike USDC from another issuer | `wrong_asset` | needs_review | [293e608300…](https://stellar.expert/explorer/testnet/tx/293e608300bf363010b71a0804f0a0e998b51309756f5333c3fbd8efaaa3745d) | 7 |
| E8 | No memo | `unmatched` | pending | [32b663a38a…](https://stellar.expert/explorer/testnet/tx/32b663a38aa6bb543d35ca2bdd785f523069cea368c25d90f2672c36bd9c5fb5) | 4 |
| E9 | Unknown reference | `unmatched` | pending | [97bb025a54…](https://stellar.expert/explorer/testnet/tx/97bb025a54e52180282820dcb35ca9afcd836359c8dd9c54b1d461c09cc9c16f) | 5 |
| E10 | Failed in a ledger (underfunded), exact amount and reference | `failed` | pending | [b8fbd4d6ca…](https://stellar.expert/explorer/testnet/tx/b8fbd4d6ca205be2ef1900712dd03bcb1d06ee7cefeb0fc958020134e05fa2bc) | 5 |
| E11 | Pays E1's order a second time | `duplicate_payment` | paid | [31984d9949…](https://stellar.expert/explorer/testnet/tx/31984d9949b472220d73264a583a6b85ab93a2d8a741f80a61afab1da86effb4) | 6 |
| E12 | Two payments in one transaction | `multiple_transfers` | needs_review | [8ed1378062…](https://stellar.expert/explorer/testnet/tx/8ed1378062363fc556799b2d86a1325dad7ef376522d8cf696d7cb3747f062c3) | 7 |
| E13 | Sent to the merchant's other account | `wrong_account` | needs_review | [836fd078b8…](https://stellar.expert/explorer/testnet/tx/836fd078b86a637d2a4b7958845ec8b0aadecf0278df65c1b2c9597d6740c737) | 132 |
| E15a | Underpaid first | `underpaid` | needs_review | [f1eed545f6…](https://stellar.expert/explorer/testnet/tx/f1eed545f6b854b939f6b632d3a62fd7b2e8d2d856d6de6a4831cbdee5b07e13) | 6 |
| E15b | then paid exactly | `verified` | paid | [b5e07be7b5…](https://stellar.expert/explorer/testnet/tx/b5e07be7b59d9c07858c2658572feb7fe410542a723e78e5dd3720abe24fb64e) | 6 |
| E16 | Reference inside a hash memo | `unmatched` | pending | [31fc06970a…](https://stellar.expert/explorer/testnet/tx/31fc06970a99808db820d31f799e1b7988ee9da226d03fee291ccef9a0297332) | 3 |
| E17 | Fee-sponsored payment | `verified` | paid | [e2156ce66c…](https://stellar.expert/explorer/testnet/tx/e2156ce66c6b477e38025152acd9b57fbb56d5a77cf33604bfa2f2fceb202f31) | 3 |

E14 (replaying the feed adds nothing) has no transaction of its own. It is proven by the automated tests.

## Reconciliation

Buckets equal received, and verified equals paid orders: **yes**.

| Asset | Received | Verified | Buckets |
|---|---|---|---|
| SUSD | 30.5000000 | 30.5000000 | verified 30.5000000 |
| USDC | 10.0000000 | 0.0000000 | wrong_asset 10.0000000 |
| XLM | 139.9999999 | 40.0000000 | verified 40.0000000, underpaid 13.9999999, overpaid 12.0000000, wrong_account 9.0000000, duplicate_payment 10.0000000, multiple_transfers 16.0000000, unmatched 39.0000000 |

Compared with the ledger itself (issued assets start at zero in the account, so its balance is exactly what it received):

- M1 SUSD: ledger balance 30.5000000, Settlr received 30.5000000 — equal
- M1 USDC: ledger balance 10.0000000, Settlr received 10.0000000 — equal

## Wallets

| Role | Address |
|---|---|
| M1 | `GC5ONJB7S2WJDTUZTZCVKGF4AMX7INHDCQBYVCUCVM77LMI2Y47OKIB2` |
| M1b | `GAWQMGN5RPOZKF4L6UNXVDYWOQ2X3OMJDQJR3K6AAJBEKUATSIHOBCFQ` |
| M2 | `GDAOYSUNSW4JEXQIQMIXZKIKIDA4NTWVOTYSCKIMGGIKR4J4RW7HLIAL` |
| P1 | `GDZ4JMRRBVAS36EBBSASGO72OPG6YDLPBOXEE6SVKEDSAT2KOEOJUQGA` |
| P2 | `GAG2HZ4XW3PTDJCKPNINLDPIGPSITKRBVW3RABO2SZSOUFTXDNM4OEVS` |
| P3 | `GCGHYOANLYG3OO62PVRVKBXPPCYLL53YYHE32DNDN5HZ5NFFRNOW5F3V` |
| I | `GCCYT4D7YNRYBV4QBVYACA2JBPC3SNONKKW4B3ZD2ILFLRSKC2P67I4S` |

## Full hashes

- E1: `7774981f8a81b47973f5edaa3746b3ba76d353c74c5244462428a079b4c194e6`
- E2: `15c8adcd895f9b616f607836994bebc4f73e951f9dae9421c103ddb9d219b931`
- E3: `9b19296202cd673a8f1d794d0c30d5f7e84a929e59c3e8f9879162f47c2b889e`
- E4: `b46cf9c34225b32e00a385e52e0429dbe2ff22d931a2265e805fd94095369a17`
- E5: `ec89dd098e7121beec9107c209f42d135248b47b727d26c790ff0f9bfa944e4a`
- E6: `20901b516893f272df6bb7a8c7d070ea9a75ebf59c1bb9b5aed1dc765eaaaaac`
- E7: `293e608300bf363010b71a0804f0a0e998b51309756f5333c3fbd8efaaa3745d`
- E8: `32b663a38aa6bb543d35ca2bdd785f523069cea368c25d90f2672c36bd9c5fb5`
- E9: `97bb025a54e52180282820dcb35ca9afcd836359c8dd9c54b1d461c09cc9c16f`
- E10: `b8fbd4d6ca205be2ef1900712dd03bcb1d06ee7cefeb0fc958020134e05fa2bc`
- E11: `31984d9949b472220d73264a583a6b85ab93a2d8a741f80a61afab1da86effb4`
- E12: `8ed1378062363fc556799b2d86a1325dad7ef376522d8cf696d7cb3747f062c3`
- E13: `836fd078b86a637d2a4b7958845ec8b0aadecf0278df65c1b2c9597d6740c737`
- E15a: `f1eed545f6b854b939f6b632d3a62fd7b2e8d2d856d6de6a4831cbdee5b07e13`
- E15b: `b5e07be7b59d9c07858c2658572feb7fe410542a723e78e5dd3720abe24fb64e`
- E16: `31fc06970a99808db820d31f799e1b7988ee9da226d03fee291ccef9a0297332`
- E17: `e2156ce66c6b477e38025152acd9b57fbb56d5a77cf33604bfa2f2fceb202f31`
