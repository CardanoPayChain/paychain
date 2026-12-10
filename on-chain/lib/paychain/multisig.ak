//// Reusable M-of-N multisig threshold logic built on ContractsLibrary's
//// pluggable `authorization.is_authorized` primitive.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/address.{VerificationKey}
use cardano/transaction.{Transaction}
use contracts_library/authorization

/// Deduplicates a list of verification key hashes while preserving first-seen
/// order, ensuring duplicate keys in script parameters can never be counted
/// multiple times toward `threshold`.
pub fn dedup_signers(
  signers: List<VerificationKeyHash>,
) -> List<VerificationKeyHash> {
  list.foldr(
    signers,
    [],
    fn(signer, acc) {
      if list.has(acc, signer) {
        acc
      } else {
        [signer, ..acc]
      }
    },
  )
}

/// Counts how many distinct authorized signers approved `self` via
/// `contracts_library/authorization.is_authorized`.
pub fn count_authorized_signers(
  unique_signers: List<VerificationKeyHash>,
  self: Transaction,
) -> Int {
  list.count(
    unique_signers,
    fn(pkh) {
      authorization.is_authorized(
        VerificationKey(pkh),
        self.extra_signatories,
        self.withdrawals,
      )
    },
  )
}

/// Validates an M-of-N (`threshold` of `signers`) multisig approval:
/// 1. `threshold > 0`
/// 2. `length(dedup_signers(signers)) >= threshold`
/// 3. At least `threshold` distinct signers authorized `self`.
pub fn validate_multisig(
  signers: List<VerificationKeyHash>,
  threshold: Int,
  self: Transaction,
) -> Bool {
  let unique = dedup_signers(signers)
  let total_unique = list.length(unique)
  and {
    threshold > 0,
    total_unique >= threshold,
    count_authorized_signers(unique, self) >= threshold,
  }
}
