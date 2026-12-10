//// Multisig threshold validation powered directly by ContractsLibrary's
//// `smart_wallet` M-of-N floor predicate (`contracts_library/smart_wallet/checks.members_signed`).
////
//// Per ContractsLibrary's Smart Wallet specification (`docs/smart-wallet/usage.md`),
//// `checks.members_signed` is the canonical composable M-of-N floor predicate:
//// it deduplicates `signers`, enforces `0 < threshold <= count(unique(signers))`,
//// and verifies at least `threshold` distinct members signed `extra_signatories`.

use aiken/crypto.{VerificationKeyHash}
use cardano/transaction.{Transaction}
use contracts_library/smart_wallet/checks

/// Validates an M-of-N (`threshold` of `signers`) multisig approval by delegating
/// directly to `contracts_library/smart_wallet/checks.members_signed`.
pub fn validate_multisig(
  signers: List<VerificationKeyHash>,
  threshold: Int,
  self: Transaction,
) -> Bool {
  checks.members_signed(signers, threshold, self.extra_signatories)
}
