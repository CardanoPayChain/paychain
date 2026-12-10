# PayChain protocol — Multisig Treasury, Batch Payroll & Linear Bonus Vesting

## Overview

**PayChain** enables SMEs and cooperatives to hold treasury funds (ADA and
native stablecoins such as `USDM`) in an **M-of-N multisig treasury script**
(e.g. 2-of-3 board members) and disburse monthly **payroll batches** in a single
atomic Cardano transaction:

1. **Direct salaries** are paid directly to each employee's payment address in
   ADA or native tokens (`USDM`).
2. **Vested bonuses** (with a scheduled `unlocks_at` date) are locked in the
   same transaction into **`ContractsLibrary`'s `linear_vesting` validator**
   (`input-output-hk/contracts-library-aiken`), with the employee as
   `beneficiary` (`VerificationKey(employee_pkh)`) and the multisig treasury
   script itself as `locker` (`Script(treasury_script_hash)`).
3. **Treasury change** returns to the same parameterized `treasury` script
   address, preserving the M-of-N threshold configuration immutably without
   relying on a mutable datum.
4. **Pluggable authorization (`withdraw-0`)**: `treasury` also implements a
   `withdraw` handler enforcing the same M-of-N threshold, composing directly
   with `ContractsLibrary`'s `authorization.is_authorized` (`Script` credential
   via `withdraw-0`) so recovering an unclaimed bonus after `recovery_time`
   requires M-of-N treasury approval rather than a single individual's key.

## Actors

| Actor | Role |
|-------|------|
| **Depositor / Organization** | Deposits ADA and/or native stablecoins (`USDM`) into the `treasury` script address. |
| **Treasury Signers (`N`)** | Authorized board/finance keyholders (`signers: List<VerificationKeyHash>`). At least `threshold` (`M`) distinct signers must co-sign any treasury payout or vesting cancellation. |
| **Coordinator (Cloudflare Worker)** | Non-custodial off-chain builder that constructs deterministic unsigned payout transactions, collects CIP-30 partial witnesses (`signTx(tx, true)`), verifies signatures, and submits once `M` witnesses are collected. Holds **no private keys**. |
| **Employee** | Receives base salary directly at their wallet address and claims vested bonuses from `linear_vesting` as they vest. |

## Assets

- **ADA (Lovelace)**: Native Cardano currency used for salaries, bonuses, fees,
  and min-UTxO deposits.
- **Stablecoins (e.g. `USDM`)**: Cardano native tokens (`PolicyId` + `AssetName`)
  held in treasury UTxOs, disbursed in payroll outputs, or locked in
  `linear_vesting` bundles (`VestedAsset`).

## Validators

### 1. `treasury` (spending, withdrawal & certificate validator)

Compiled to Plutus V3 (`on-chain/validators/treasury.ak`).

#### Parameters (baked into the script hash)
- `signers: List<VerificationKeyHash>` — list of authorized 28-byte payment key
  hashes.
- `threshold: Int` — minimum number of **distinct** authorized signers required
  (`1 <= threshold <= count(unique(signers))`).

> **Why parameterized instead of datum-configured?** Baking `(signers, threshold)`
> into the script parameters makes the multisig policy immutable for that
> treasury address. Change outputs sent back to `treasury` can never suffer from
> datum corruption or datum-omission attacks.

#### Datum
- Optional / ignored on-chain (`Option<Data>`). Treasury UTxOs may carry no
  datum or an optional audit tag.

#### Redeemer (`TreasuryRedeemer`)
- `Payout { batch_id: ByteArray }` (constructor `0`): Disburses payroll batch
  `batch_id` (recording the batch identifier on-chain for accounting and
  reconciliation).
- `Transfer` (constructor `1`): General multisig treasury transfer or UTxO
  consolidation.

#### Rules
Let `U = unique(signers)` (preserving only unique verification key hashes). In
all handlers (`spend`, `withdraw`, `publish`), validation delegates directly to
**`ContractsLibrary`'s Smart Wallet M-of-N floor predicate**
(`contracts_library/smart_wallet/checks.members_signed(signers, threshold, tx.extra_signatories)`),
which succeeds **if and only if**:
1. `threshold > 0`
2. `length(U) >= threshold`
3. At least `threshold` distinct signers in `U` appear in `tx.extra_signatories`.

| Purpose | Meaning |
|---------|---------|
| `spend` | Releases treasury UTxO(s) when at least `threshold` unique signers sign `tx.extra_signatories`. |
| `withdraw` | Approves a `ContractsLibrary` `withdraw-0` `Script(treasury_hash)` authorization (e.g. `Cancel` on `linear_vesting`) when at least `threshold` unique signers sign. |
| `publish` | Approves stake credential registration/deregistration for `treasury` when at least `threshold` unique signers sign. |

---

### 2. `linear_vesting` (spending validator — `ContractsLibrary`)

Imported directly from `input-output-hk/contracts-library-aiken` (`v0.2.0`) via
`contracts_library/vesting/linear` and `contracts_library/vesting/types`
(`on-chain/validators/linear_vesting.ak`).

#### Parameters
- None (unparameterized standard `ContractsLibrary` script).

#### Inline Datum (`VestingDatum`)
- `beneficiary: Credential` — `VerificationKey(employee_pkh)`.
- `locker: Credential` — `Script(treasury_script_hash)` (or `VerificationKey`
  when delegated).
- `vesting: List<VestedAsset>` — strictly ascending `(policy, name)` bundle of
  locked assets and original `total` amounts.
- `start_time: Int` — POSIX ms when vesting starts.
- `end_time: Int` — POSIX ms when 100% of the bonus unlocks (`bonus.unlocksAt`).
- `recovery_time: Int` — POSIX ms (`> end_time`) after which `locker` may cancel
  and recover unclaimed remainder.

#### Redeemer (`VestingRedeemer`)
- `Claim` (constructor `0`): `linear.validate_claim(vesting_datum, own_output, tx)`
  — requires `beneficiary` authorization, `tx.validity_range` lower bound after
  `start_time`, and continuing output preserving `vesting_datum` verbatim with
  at least the unvested remainder (unless fully vested).
- `Cancel` (constructor `1`): `linear.validate_cancel(vesting_datum, tx)` —
  requires `locker` authorization (via `withdraw-0` of `treasury` when
  `locker = Script(treasury_hash)`) and `tx.validity_range` strictly after
  `recovery_time`.

## Transactions

### 1. Fund Treasury
| Field | Value |
|-------|-------|
| Inputs | Funding wallet UTxOs |
| Outputs | ADA and/or native stablecoins (`USDM`) sent to `treasury(signers, threshold)` address |

### 2. Execute Payroll Batch (`Payout { batch_id }`)
| Field | Value |
|-------|-------|
| Inputs | One or more `treasury` UTxOs covering batch salaries + bonuses + fees (plus sponsor/fee UTxO if external fee payer is used) |
| Redeemers | `Payout { batch_id }` on each spent `treasury` UTxO |
| Required Signers | At least `threshold` (e.g. 2 of 3) distinct PKHs from `signers` in `extra_signatories` |
| Outputs | 1. Direct salary outputs to each employee address (`ADA` / `USDM`)<br>2. One `linear_vesting` output per vested bonus with inline `VestingDatum`<br>3. Remaining treasury balance returned to `treasury` script address |

### 3. Claim Vested Bonus (`Claim`)
| Field | Value |
|-------|-------|
| Inputs | Employee's `linear_vesting` UTxO + fee/collateral UTxO |
| Redeemer | `Claim` |
| Validity | `valid_from >= start_time` (for full unlock, `valid_from >= end_time`) |
| Required Signers | Employee's `VerificationKeyHash` (`beneficiary`) |
| Outputs | Vested assets to employee (+ continuing `linear_vesting` UTxO with remainder if partially claimed before `end_time`) |

### 4. Recover Unclaimed Bonus (`Cancel`)
| Field | Value |
|-------|-------|
| Inputs | Expired `linear_vesting` UTxO |
| Withdrawals | `Script(treasury_hash) -> 0` (`withdraw-0` authorization) |
| Validity | `valid_from > recovery_time` |
| Required Signers | At least `threshold` distinct `signers` of `treasury` |
| Outputs | Recovered assets returned to `treasury` script address |

## Invariants

1. **Threshold safety (no single point of compromise).** No ADA or native token
   can leave `treasury` unless at least `threshold` **distinct** keys from
   `signers` sign the exact transaction body hash (`tx_body_hash`). Duplicate
   entries in `signers` are deduplicated before counting.
2. **Non-custodial coordination.** Partial signing (`CIP-30 signTx(tx, true)`)
   binds every approval witness to exact inputs, employee recipients, amounts,
   vesting datums, and treasury change outputs. Modifying any field invalidates
   all collected witnesses.
3. **Immutable treasury policy.** Because `(signers, threshold)` are script
   parameters, treasury change returned to `treasury` automatically inherits the
   identical multisig policy without relying on datum validation.
4. **Formally verified bonus schedules.** Bonus vesting delegates directly to
   `ContractsLibrary`'s `linear_vesting` predicates, guaranteeing monotonic
   release (`vested_quantity`) and preventing premature withdrawal or single-key
   rug pulls (`locker = Script(treasury_hash)`).

## Implementation

- Validators: `on-chain/` (Aiken v1.1.24 + `input-output-hk/contracts-library-aiken` v0.2.0).
- Transaction builders: `off-chain/` (MeshJS v2.0.1 + `@contracts-library/meshjs` v0.2.0).
- Non-custodial API & witness coordinator: `worker/` (Cloudflare Worker).
- Web application & CSV/PDF reconciliation: `frontend/` (React + Vite).
- Compiled interface contract: `blueprint/plutus.json` (CIP-57).
