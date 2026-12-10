# Protocol specification

This folder holds the **specification** of **PayChain**: what the protocol
does and why it is safe, written as plain text (Markdown) for people to read.
Nothing in it is executed or built.

Use it to design a change before writing validators, and to review changes
against: if the code and the spec disagree, one of them is wrong.

## Conventions

- One document per protocol or feature (e.g. `paychain.md`). Add new ones next
  to it and list them below.
- Each document describes **actors**, **assets**, **validators** (parameters,
  datum, redeemer, and the rules they enforce), **transactions** (inputs,
  outputs, withdrawals, validity), and the **invariants** the protocol must keep.
- Keep the spec in step with the code: a pull request that changes a validator
  updates its spec in the same change.
- Formal, machine-checked specifications for `linear_vesting` are maintained
  upstream in [`input-output-hk/contracts-library`](https://github.com/input-output-hk/contracts-library)
  (Lean 4). This folder is the human-readable source of intent for PayChain.

## Documents

- [`paychain.md`](paychain.md): Multisig treasury, batch payroll disbursement
  (ADA & stablecoins), and `ContractsLibrary` linear bonus vesting.
