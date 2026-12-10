# PayChain — Frontend

On-chain payroll for SMEs and cooperatives: multisig treasury (2-of-3), salaries in ADA or a stablecoin, vested bonuses, and reconciliation with payslips for the accountant.

Stack: Vite + React + TypeScript + Tailwind v4 + MeshJS (wallet) + jsPDF.

## Run

```bash
cd frontend
cp .env.example .env
npm install
npm run dev        # http://localhost:5173
```

With `VITE_DATA_MODE=mock` the whole flow works with demo data:
**New payroll → Approvals (sign 2 of 3) → Execute payout → Reconciliation (CSV / PDF payslip)**.

## Add to the cardano-init repo

1. Copy this `frontend/` folder to the root of the repo created by `cardano-init`.
2. Add to the root `Justfile`:

```just
frontend:
    cd frontend && npm install && npm run dev
```

3. Document `just frontend` in the main README.

## Going live (preprod)

`src/lib/api.ts` lists the integration points with the Cloudflare Worker:

| Frontend action      | Worker endpoint                     | On-chain                                   |
|----------------------|-------------------------------------|--------------------------------------------|
| Load treasury        | `GET /treasury`                     | Query UTxOs at the treasury script address |
| Propose batch        | `POST /batches`                     | Off-chain (stored in the Worker)           |
| Sign as signer       | `POST /batches/:id/payout-tx` then `POST /batches/:id/witness` | `wallet.signTx(tx, true)` (partial sign) |
| Execute payout       | `POST /batches/:id/submit`          | Spend from the multisig script, pay each employee; bonuses go to a vesting script |
| Reconciliation       | `GET /batches`                      | Tx hashes linked to the explorer           |

To switch: set `VITE_DATA_MODE=live` and replace the actions in `src/lib/store.tsx` with the calls in `api.ts`.

## Structure

```
src/
  lib/        types, config, mock data, store (state), api (Worker), export (CSV/PDF)
  components/ Layout (nav + wallet), StatusBadge
  pages/      Dashboard, Employees, NewPayroll, Approvals, Reconciliation
```

## Third-party code

MeshJS, React, React Router, Tailwind CSS, jsPDF and jspdf-autotable (all open source, see `package.json`).
