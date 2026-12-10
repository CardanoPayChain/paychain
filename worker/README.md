# PayChain Cloudflare Worker (`worker/`)

Non-custodial HTTP API and partial-witness coordinator for **PayChain**. It
implements every endpoint consumed by [`frontend/src/lib/api.ts`](../frontend/src/lib/api.ts)
and builds Plutus V3 transactions through [`paychain-off-chain`](../off-chain)
(`MeshJS` + `@contracts-library/meshjs`).

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/health` | Service status, active network, derived `treasury` & `linear_vesting` script addresses |
| `GET` | `/treasury` | Multisig treasury metadata, signers, threshold, and live (or seeded) `ADA` / `USDM` balances |
| `PUT` | `/treasury/signers` | Configure real 56-hex-char board signer PKHs & recompute the Plutus V3 `scriptAddress` |
| `GET` | `/employees` | List registered employees |
| `POST` | `/employees` | Create or update an employee |
| `GET` | `/batches` | List payroll batches |
| `POST` | `/batches` | Propose a new payroll batch (`status = "pending"`) |
| `POST` | `/batches/:id/payout-tx` | Build & freeze deterministic `{ unsignedTx }` (salaries + `ContractsLibrary` `linear_vesting` bonuses) |
| `POST` | `/batches/:id/witness` | Verify & merge one signer's CIP-30 partial witness (`{ signedTx, pkh }`); transitions to `"approved"` at threshold |
| `POST` | `/batches/:id/submit` | Submit assembled M-of-N signed transaction on-chain and return `{ txHash }` |

## Local Development

```bash
cp worker/.dev.vars.example worker/.dev.vars
# Edit worker/.dev.vars with DEMETER_API_KEY (or BLOCKFROST_PROJECT_ID / INDEXER_URL)
just worker        # Starts Wrangler on http://localhost:8787
```

## Build & Test

```bash
just build-worker
just test-worker
```
