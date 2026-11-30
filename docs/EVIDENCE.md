# Testnet evidence

Generated 2026-11-29T20:10:59.102Z by `pnpm evidence:run` against a local API and worker, on live Stellar Testnet. Result: **17 of 17 scenarios as expected**.

Every hash was also fetched from Horizon and from Stellar RPC, and both agreed with Settlr on success or failure unless noted. Raw responses are in [evidence/](../evidence/). Explorer links stop working after the next Testnet reset.

| # | Scenario | Transfer outcome | Order status | Transaction | Seconds to record |
|---|---|---|---|---|---|
| E1 | Exact XLM | `verified` | paid | [7956ce000e…](https://stellar.expert/explorer/testnet/tx/7956ce000e4268d3a9ae683c7ed223a5a3ba54e83ee102d8c733c7a8f814fe13) | 6 |
| E2 | Exact issued asset | `verified` | paid | [d8c166b4b1…](https://stellar.expert/explorer/testnet/tx/d8c166b4b1f4f6648a87ff27065974d7e51f5e1aa9fb64e392c91a7771014919) | 4 |
| E3 | Exact, second merchant | `verified` | paid | [f3d88323bc…](https://stellar.expert/explorer/testnet/tx/f3d88323bc1de59e7ae50b9aa054fd8d77f31c1c90a95aadba6fd35a33fc4005) | 12 |
| E4 | Path payment: pays XLM, merchant gets exact SUSD | `verified` | paid | [5b7c6480d6…](https://stellar.expert/explorer/testnet/tx/5b7c6480d6a178ed64da140259a56ddd9f7458b105e1350eadc3100f6815add0) | 12 |
| E5 | Underpaid by one stroop | `underpaid` | needs_review | [2881a72722…](https://stellar.expert/explorer/testnet/tx/2881a72722879ca0da63c72e99144015b5baf0a822d089d6e8006d54b1c7e9b3) | 2 |
| E6 | Overpaid | `overpaid` | needs_review | [960a6a09df…](https://stellar.expert/explorer/testnet/tx/960a6a09dfee4b2f6612168c01e752b09e4771e9fe8a5e7fffeb0de2560df549) | 2 |
| E7 | Look-alike USDC from another issuer | `wrong_asset` | needs_review | [2f2cdf1512…](https://stellar.expert/explorer/testnet/tx/2f2cdf15121181830238f0217fd1bd384a60e96d0f3028eadb62a1628b24756f) | 4 |
| E8 | No memo | `unmatched` | pending | [5aca59c1de…](https://stellar.expert/explorer/testnet/tx/5aca59c1de20f5cd28d00b72486d5fb82558c55246c63f3b573d53df99e43774) | 6 |
| E9 | Unknown reference | `unmatched` | pending | [908af9e930…](https://stellar.expert/explorer/testnet/tx/908af9e930b8b84743d7aa0e2cab509a71871690c6b9ea3b5e4e6f93085067c0) | 2 |
| E10 | Failed in a ledger (underfunded), exact amount and reference | `failed` | pending | [19aa8d0fe8…](https://stellar.expert/explorer/testnet/tx/19aa8d0fe84a8a03035c778048fa079601c741b5f2a9aad765eb0945d512f183) | 2 |
| E11 | Pays E1's order a second time | `duplicate_payment` | paid | [7f174753ea…](https://stellar.expert/explorer/testnet/tx/7f174753eac4023c6bfa74143e336c83c6cff939b404166cc8134751bbd4554f) | 10 |
| E12 | Two payments in one transaction | `multiple_transfers` | needs_review | [1b0cb20c8b…](https://stellar.expert/explorer/testnet/tx/1b0cb20c8b791005bf328ebb4cdf1a49e81c799e6e47871f44d5b88f5bf06888) | 2 |
| E13 | Sent to the merchant's other account | `wrong_account` | needs_review | [a2fa14ccd9…](https://stellar.expert/explorer/testnet/tx/a2fa14ccd9dac9a91f3c4237b0c1ed589cec6aba5162694a9a4f708e8740a86c) | 131 |
| E15a | Underpaid first | `underpaid` | needs_review | [cb4db9d6ab…](https://stellar.expert/explorer/testnet/tx/cb4db9d6ab2ab4a221ab146d1b83cd43e0679238885b4c3c3ce0390706d57a9c) | 4 |
| E15b | then paid exactly | `verified` | paid | [f840966699…](https://stellar.expert/explorer/testnet/tx/f8409666993acf99bca1375fdeef6007feb96985a0ace7728f9b08a3e0fe0664) | 6 |
| E16 | Reference inside a hash memo | `unmatched` | pending | [9d993309cf…](https://stellar.expert/explorer/testnet/tx/9d993309cf90dd29ce5fc74d37f27a3a479a4ba4e26e207b381e06eca6cc3dd6) | 6 |
| E17 | Fee-sponsored payment | `verified` | paid | [088034711c…](https://stellar.expert/explorer/testnet/tx/088034711ccb69e5d82f7649dcbe83b1b193ee5259b6bd8fb560442857abc6d2) | 2 |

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
| M1 | `GAKXI6TLSH57MLEJ7N2RD62PXC6QWDO55YFCSDUM7GSARF5OLJTAPY3K` |
| M1b | `GAMZPVAWSG6QBD6Y4KGZFHYMAX3OYWRR6QD5TOTRANCV6FJRZNITABRS` |
| M2 | `GAXYXPHQTCSZQ5X2JHHD4QOPI5GPLVOSPXREE2KT3NQK5ILLE6CXNVZP` |
| P1 | `GD3HVKSXNDSR2XUJPI2B2T4OCLZ4CTNVA7FH4BPGWSGV5ZVLRHYJ52ZQ` |
| P2 | `GDKNISTOAIY2437QQFR7CH6RMZYU6P5FWTB5EA325B36ZWMCON7MC2C2` |
| P3 | `GAJSXALLWRVPTAY6CCYC4VG5IHZUURVY6KCIZ3K2UQQ6WMUNW6KQG3BB` |
| I | `GCG66BU25NPFUCNVWZMRI23MCUBJYCUP4QL2VB63YGYNE4VZTOO4C3UG` |

## Full hashes

- E1: `7956ce000e4268d3a9ae683c7ed223a5a3ba54e83ee102d8c733c7a8f814fe13`
- E2: `d8c166b4b1f4f6648a87ff27065974d7e51f5e1aa9fb64e392c91a7771014919`
- E3: `f3d88323bc1de59e7ae50b9aa054fd8d77f31c1c90a95aadba6fd35a33fc4005`
- E4: `5b7c6480d6a178ed64da140259a56ddd9f7458b105e1350eadc3100f6815add0`
- E5: `2881a72722879ca0da63c72e99144015b5baf0a822d089d6e8006d54b1c7e9b3`
- E6: `960a6a09dfee4b2f6612168c01e752b09e4771e9fe8a5e7fffeb0de2560df549`
- E7: `2f2cdf15121181830238f0217fd1bd384a60e96d0f3028eadb62a1628b24756f`
- E8: `5aca59c1de20f5cd28d00b72486d5fb82558c55246c63f3b573d53df99e43774`
- E9: `908af9e930b8b84743d7aa0e2cab509a71871690c6b9ea3b5e4e6f93085067c0`
- E10: `19aa8d0fe84a8a03035c778048fa079601c741b5f2a9aad765eb0945d512f183`
- E11: `7f174753eac4023c6bfa74143e336c83c6cff939b404166cc8134751bbd4554f`
- E12: `1b0cb20c8b791005bf328ebb4cdf1a49e81c799e6e47871f44d5b88f5bf06888`
- E13: `a2fa14ccd9dac9a91f3c4237b0c1ed589cec6aba5162694a9a4f708e8740a86c`
- E15a: `cb4db9d6ab2ab4a221ab146d1b83cd43e0679238885b4c3c3ce0390706d57a9c`
- E15b: `f8409666993acf99bca1375fdeef6007feb96985a0ace7728f9b08a3e0fe0664`
- E16: `9d993309cf90dd29ce5fc74d37f27a3a479a4ba4e26e207b381e06eca6cc3dd6`
- E17: `088034711ccb69e5d82f7649dcbe83b1b193ee5259b6bd8fb560442857abc6d2`
