# Settlr

Merchant payment verification and reconciliation on Stellar **Testnet**. A merchant creates an order, the customer pays it from any Stellar wallet, and Settlr decides from ledger data alone whether that order was paid. Anything that is not an exact match goes to review with the reason attached.

Settlr never holds keys or funds, and nobody can mark an order as paid by hand.

**Status:** backend (NestJS) and web app (Next.js: landing page, dashboard, pay page) built, connected and live at **https://usesettlr.xyz**.

## Run it

```bash
pnpm install
pnpm dev        # Postgres, API, worker and web app together: http://localhost:3100
```

Needs Node 22.12+ and pnpm, and no Docker. With it running, `pnpm journey` plays the whole product in a real browser on real Testnet payments: sign up, add an account, take a wallet payment, handle exceptions, reconcile. The captioned demonstration is [demo/settlr-demo.mp4](demo/settlr-demo.mp4).

### Or run the parts yourself

Needs Node 22.12+ and pnpm.

```bash
pnpm install
cd apps/backend
cp .env.example .env          # then set BETTER_AUTH_SECRET: openssl rand -base64 32

docker compose -f ../../compose.yaml up -d   # Postgres, or without Docker:  pnpm db:dev

pnpm build && pnpm db:migrate
pnpm start:api                # http://localhost:4000/api/health
pnpm start:worker             # in a second terminal; watches Testnet
```

```bash
cd ../web && pnpm build && pnpm start   # in a third terminal: http://localhost:3100
```

For the web app, set `PORT=4100` and `APP_URL=http://localhost:3100` in `apps/backend/.env`. `pnpm seed:demo` (in `apps/backend`) fills a local demo merchant with real Testnet payments; its login is at the top of `scripts/seed-demo.ts` and is for local use only.

```bash
pnpm test                     # unit and integration, on a real temporary Postgres
pnpm test:live                # checks the live Horizon format
pnpm evidence:run             # every scenario on live Testnet, with the API and worker running
```

After a Testnet reset, syncing stops on purpose. Run `pnpm epoch:start --confirm`, then add accounts again.

## Documents

| Document | Read it for |
|---|---|
| [Submission](docs/SUBMISSION.md) | Every requirement and its proof |
| [Test results](docs/TEST-RESULTS.md) | What was run and what happened |
| [Architecture](docs/ARCHITECTURE.md) | Components, data flow, security, deployment |
| [Verification](docs/VERIFICATION.md) | Exactly how a transfer is checked and matched |
| [API](docs/API.md) | Routes |
| [Data model](docs/DATA-MODEL.md) | Tables, and what the database itself refuses |
| [Decisions](docs/DECISIONS.md) | Each choice, what it was chosen over, and what it costs |
| [Testing](docs/TESTING.md) | Test plan and scenarios |
| [Evidence](docs/EVIDENCE.md) | Testnet hashes for every scenario |
| [Plan](docs/PLAN.md) | Build order, risks, requirement coverage, open questions |
