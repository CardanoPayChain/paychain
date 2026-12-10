//// PayChain M-of-N Multisig Treasury validator.
//// See `spec/paychain.md` §Validators.

use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Credential}
use cardano/certificate.{Certificate}
use cardano/transaction.{OutputReference, Transaction}
use paychain/multisig

/// On-chain action executed against the multisig treasury.
pub type TreasuryRedeemer {
  /// Disburses a payroll batch (records `batch_id` on-chain for audit & reconciliation).
  Payout { batch_id: ByteArray }
  /// General treasury transfer or UTxO consolidation.
  Transfer
}

/// Parameterized M-of-N multisig treasury validator.
///
/// - `spend`: authorizes payroll batch payouts and treasury transfers when at
///   least `threshold` distinct signers from `signers` sign the transaction.
/// - `withdraw`: implements the ContractsLibrary `withdraw-0` pluggable `Script`
///   authorizer convention (`contracts_library/authorization.ak`), allowing the
///   treasury script itself to serve as `VestingDatum.locker = Script(hash)`
///   for vested employee bonuses.
/// - `publish`: authorizes stake credential registration/deregistration for the
///   `withdraw-0` authorizer under the same M-of-N threshold.
validator treasury(signers: List<VerificationKeyHash>, threshold: Int) {
  spend(
    _datum: Option<Data>,
    _redeemer: TreasuryRedeemer,
    _own_ref: OutputReference,
    self: Transaction,
  ) {
    multisig.validate_multisig(signers, threshold, self)
  }

  withdraw(_redeemer: Data, _account: Credential, self: Transaction) {
    multisig.validate_multisig(signers, threshold, self)
  }

  publish(_redeemer: Data, _certificate: Certificate, self: Transaction) {
    multisig.validate_multisig(signers, threshold, self)
  }

  else(_) {
    fail
  }
}
