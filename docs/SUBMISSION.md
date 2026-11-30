# Submission

| Deliverable | Where |
|---|---|
| Live app | **https://usesettlr.xyz** |
| Source code | **https://github.com/Timi16/Settlr** |
| Recorded demonstration | [demo/settlr-demo.mp4](../demo/settlr-demo.mp4), captioned, recorded on the live app |
| Screenshots | [demo/screenshots/](../demo/screenshots/) |
| Verification and matching logic | [VERIFICATION.md](VERIFICATION.md) |
| Test results | [TEST-RESULTS.md](TEST-RESULTS.md) |
| Testnet hashes with Explorer links | [EVIDENCE.md](EVIDENCE.md), 17 hashes |
| Setup instructions | [README](../README.md) |

**To try it:** create an account, add a Testnet address, create an order, and pay it from the payment page with Freighter on its test network, or from any wallet with the reference as a text memo.

## Each requirement, and its proof

Times are in the demo video.

| Requirement | Evidence | Video |
|---|---|---|
| A merchant can access the dashboard and create payment orders | Screenshots 03, 16 | 0:23, 0:48 |
| Each order has a unique order ID and payment reference | Database constraints; tests "orders get a unique ID and reference" | 0:48 |
| Actual Testnet transaction data is retrieved | [E1](https://stellar.expert/explorer/testnet/tx/7774981f8a81b47973f5edaa3746b3ba76d353c74c5244462428a079b4c194e6) to [E17](https://stellar.expert/explorer/testnet/tx/e2156ce66c6b477e38025152acd9b57fbb56d5a77cf33604bfa2f2fceb202f31), each confirmed by Horizon and Stellar RPC | 1:24 |
| Verified against receiving account, asset and amount | [E1](https://stellar.expert/explorer/testnet/tx/7774981f8a81b47973f5edaa3746b3ba76d353c74c5244462428a079b4c194e6), [E2](https://stellar.expert/explorer/testnet/tx/15c8adcd895f9b616f607836994bebc4f73e951f9dae9421c103ddb9d219b931), [E4](https://stellar.expert/explorer/testnet/tx/b46cf9c34225b32e00a385e52e0429dbe2ff22d931a2265e805fd94095369a17); nine checks stored per payment | 1:24 |
| Matched to the correct order | [E1](https://stellar.expert/explorer/testnet/tx/7774981f8a81b47973f5edaa3746b3ba76d353c74c5244462428a079b4c194e6), [E2](https://stellar.expert/explorer/testnet/tx/15c8adcd895f9b616f607836994bebc4f73e951f9dae9421c103ddb9d219b931), [E3](https://stellar.expert/explorer/testnet/tx/9b19296202cd673a8f1d794d0c30d5f7e84a929e59c3e8f9879162f47c2b889e) | 1:24 |
| Status updates automatically | [E1](https://stellar.expert/explorer/testnet/tx/7774981f8a81b47973f5edaa3746b3ba76d353c74c5244462428a079b4c194e6); 24-step browser test | 1:03, 1:54 |
| Duplicate processing is prevented | Production replay in [TEST-RESULTS.md](TEST-RESULTS.md); [E11](https://stellar.expert/explorer/testnet/tx/31984d9949b472220d73264a583a6b85ab93a2d8a741f80a61afab1da86effb4) for a second real payment | 3:57, 4:19 |
| Unmatched transactions identified and flagged | [E8](https://stellar.expert/explorer/testnet/tx/32b663a38aa6bb543d35ca2bdd785f523069cea368c25d90f2672c36bd9c5fb5), [E9](https://stellar.expert/explorer/testnet/tx/97bb025a54e52180282820dcb35ca9afcd836359c8dd9c54b1d461c09cc9c16f), [E16](https://stellar.expert/explorer/testnet/tx/31fc06970a99808db820d31f799e1b7988ee9da226d03fee291ccef9a0297332) | 2:35 |
| Underpaid and overpaid handled | [E5](https://stellar.expert/explorer/testnet/tx/ec89dd098e7121beec9107c209f42d135248b47b727d26c790ff0f9bfa944e4a), [E6](https://stellar.expert/explorer/testnet/tx/20901b516893f272df6bb7a8c7d070ea9a75ebf59c1bb9b5aed1dc765eaaaaac), [E15a](https://stellar.expert/explorer/testnet/tx/f1eed545f6b854b939f6b632d3a62fd7b2e8d2d856d6de6a4831cbdee5b07e13), [E15b](https://stellar.expert/explorer/testnet/tx/b5e07be7b59d9c07858c2658572feb7fe410542a723e78e5dd3720abe24fb64e) | 1:54, 2:14 |
| Failed transactions never successful | [E10](https://stellar.expert/explorer/testnet/tx/b8fbd4d6ca205be2ef1900712dd03bcb1d06ee7cefeb0fc958020134e05fa2bc) | 3:31 |
| Five or more hashes across several wallets | 17 hashes, 6 payer and merchant wallets plus an issuer | |
| Matching and exception scenarios | [EVIDENCE.md](EVIDENCE.md) | |
| Whole workflow, order to reconciliation | The whole video | 0:07 to the end |

## Hashes

| | Transaction |
|---|---|
| E1 | [`7774981f8a81b47973f5edaa3746b3ba76d353c74c5244462428a079b4c194e6`](https://stellar.expert/explorer/testnet/tx/7774981f8a81b47973f5edaa3746b3ba76d353c74c5244462428a079b4c194e6) |
| E2 | [`15c8adcd895f9b616f607836994bebc4f73e951f9dae9421c103ddb9d219b931`](https://stellar.expert/explorer/testnet/tx/15c8adcd895f9b616f607836994bebc4f73e951f9dae9421c103ddb9d219b931) |
| E3 | [`9b19296202cd673a8f1d794d0c30d5f7e84a929e59c3e8f9879162f47c2b889e`](https://stellar.expert/explorer/testnet/tx/9b19296202cd673a8f1d794d0c30d5f7e84a929e59c3e8f9879162f47c2b889e) |
| E4 | [`b46cf9c34225b32e00a385e52e0429dbe2ff22d931a2265e805fd94095369a17`](https://stellar.expert/explorer/testnet/tx/b46cf9c34225b32e00a385e52e0429dbe2ff22d931a2265e805fd94095369a17) |
| E5 | [`ec89dd098e7121beec9107c209f42d135248b47b727d26c790ff0f9bfa944e4a`](https://stellar.expert/explorer/testnet/tx/ec89dd098e7121beec9107c209f42d135248b47b727d26c790ff0f9bfa944e4a) |
| E6 | [`20901b516893f272df6bb7a8c7d070ea9a75ebf59c1bb9b5aed1dc765eaaaaac`](https://stellar.expert/explorer/testnet/tx/20901b516893f272df6bb7a8c7d070ea9a75ebf59c1bb9b5aed1dc765eaaaaac) |
| E7 | [`293e608300bf363010b71a0804f0a0e998b51309756f5333c3fbd8efaaa3745d`](https://stellar.expert/explorer/testnet/tx/293e608300bf363010b71a0804f0a0e998b51309756f5333c3fbd8efaaa3745d) |
| E8 | [`32b663a38aa6bb543d35ca2bdd785f523069cea368c25d90f2672c36bd9c5fb5`](https://stellar.expert/explorer/testnet/tx/32b663a38aa6bb543d35ca2bdd785f523069cea368c25d90f2672c36bd9c5fb5) |
| E9 | [`97bb025a54e52180282820dcb35ca9afcd836359c8dd9c54b1d461c09cc9c16f`](https://stellar.expert/explorer/testnet/tx/97bb025a54e52180282820dcb35ca9afcd836359c8dd9c54b1d461c09cc9c16f) |
| E10 | [`b8fbd4d6ca205be2ef1900712dd03bcb1d06ee7cefeb0fc958020134e05fa2bc`](https://stellar.expert/explorer/testnet/tx/b8fbd4d6ca205be2ef1900712dd03bcb1d06ee7cefeb0fc958020134e05fa2bc) |
| E11 | [`31984d9949b472220d73264a583a6b85ab93a2d8a741f80a61afab1da86effb4`](https://stellar.expert/explorer/testnet/tx/31984d9949b472220d73264a583a6b85ab93a2d8a741f80a61afab1da86effb4) |
| E12 | [`8ed1378062363fc556799b2d86a1325dad7ef376522d8cf696d7cb3747f062c3`](https://stellar.expert/explorer/testnet/tx/8ed1378062363fc556799b2d86a1325dad7ef376522d8cf696d7cb3747f062c3) |
| E13 | [`836fd078b86a637d2a4b7958845ec8b0aadecf0278df65c1b2c9597d6740c737`](https://stellar.expert/explorer/testnet/tx/836fd078b86a637d2a4b7958845ec8b0aadecf0278df65c1b2c9597d6740c737) |
| E15a | [`f1eed545f6b854b939f6b632d3a62fd7b2e8d2d856d6de6a4831cbdee5b07e13`](https://stellar.expert/explorer/testnet/tx/f1eed545f6b854b939f6b632d3a62fd7b2e8d2d856d6de6a4831cbdee5b07e13) |
| E15b | [`b5e07be7b59d9c07858c2658572feb7fe410542a723e78e5dd3720abe24fb64e`](https://stellar.expert/explorer/testnet/tx/b5e07be7b59d9c07858c2658572feb7fe410542a723e78e5dd3720abe24fb64e) |
| E16 | [`31fc06970a99808db820d31f799e1b7988ee9da226d03fee291ccef9a0297332`](https://stellar.expert/explorer/testnet/tx/31fc06970a99808db820d31f799e1b7988ee9da226d03fee291ccef9a0297332) |
| E17 | [`e2156ce66c6b477e38025152acd9b57fbb56d5a77cf33604bfa2f2fceb202f31`](https://stellar.expert/explorer/testnet/tx/e2156ce66c6b477e38025152acd9b57fbb56d5a77cf33604bfa2f2fceb202f31) |

Explorer links stop working when Testnet is next reset. The raw responses are kept in [evidence/](../evidence/).

## Three things to know

- The interface shows a **View proof** link instead of raw hashes and does not use the word "Testnet", by the owner's choice ([D-15](DECISIONS.md)). The full hashes are in the CSV exports, the API and the list above.
- Scene 11 of the video checks the account again and finds nothing new. The stronger proof, re-reading the whole history on production, is in [TEST-RESULTS.md](TEST-RESULTS.md).
- In the video and the browser test the customer's wallet is a stand-in for the Freighter extension. It speaks Freighter's messages and signs real Testnet transactions with a real key.
