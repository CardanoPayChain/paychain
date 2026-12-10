use aiken/interval
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets
use cardano/transaction.{InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder}
use contracts_library/vesting/linear
use contracts_library/vesting/types.{VestedAsset, VestingDatum}
use paychain/multisig

const signer_ana = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
const signer_carlos = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
const signer_lucia = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
const outsider = #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"
const employee_martin = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"
const treasury_hash = #"11111111111111111111111111111111111111111111111111111111"
const vesting_hash = #"22222222222222222222222222222222222222222222222222222222"

fn board_signers() {
  [signer_ana, signer_carlos, signer_lucia]
}

test multisig_approves_2_of_3() {
  let tx =
    Transaction {
      ..placeholder,
      extra_signatories: [signer_ana, signer_carlos],
    }
  multisig.validate_multisig(board_signers(), 2, tx)
}

test multisig_approves_3_of_3() {
  let tx =
    Transaction {
      ..placeholder,
      extra_signatories: [signer_ana, signer_carlos, signer_lucia],
    }
  multisig.validate_multisig(board_signers(), 2, tx)
}

test multisig_rejects_1_of_3() {
  let tx =
    Transaction { ..placeholder, extra_signatories: [signer_ana] }
  !multisig.validate_multisig(board_signers(), 2, tx)
}

test multisig_rejects_outsider_plus_one_valid_signer() {
  let tx =
    Transaction {
      ..placeholder,
      extra_signatories: [signer_ana, outsider],
    }
  !multisig.validate_multisig(board_signers(), 2, tx)
}

test multisig_deduplicates_duplicate_signer_parameters() {
  // Even if `signer_ana` is listed twice in `signers`, a single signature from
  // Ana must NOT satisfy a threshold of 2.
  let dup_signers = [signer_ana, signer_ana, signer_carlos]
  let tx =
    Transaction { ..placeholder, extra_signatories: [signer_ana] }
  !multisig.validate_multisig(dup_signers, 2, tx)
}

test multisig_rejects_zero_or_impossible_threshold() {
  let tx =
    Transaction {
      ..placeholder,
      extra_signatories: [signer_ana, signer_carlos, signer_lucia],
    }
  and {
    !multisig.validate_multisig(board_signers(), 0, tx),
    !multisig.validate_multisig(board_signers(), 4, tx),
  }
}

test employee_claims_fully_vested_bonus_via_contracts_library() {
  let datum =
    VestingDatum {
      beneficiary: VerificationKey(employee_martin),
      locker: Script(treasury_hash),
      vesting: [VestedAsset { policy: #"", name: #"", total: 500_000_000 }],
      start_time: 1_000,
      end_time: 2_000,
      recovery_time: 3_000,
    }
  let own_output =
    Output {
      address: Address {
        payment_credential: Script(vesting_hash),
        stake_credential: None,
      },
      value: assets.from_lovelace(500_000_000),
      datum: InlineDatum(datum),
      reference_script: None,
    }
  let own_ref = OutputReference { transaction_id: #"00", output_index: 0 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [Input { output_reference: own_ref, output: own_output }],
      validity_range: interval.after(2_500),
      extra_signatories: [employee_martin],
    }
  linear.validate_claim(datum, own_output, tx)
}

test treasury_multisig_cancels_expired_bonus_via_withdraw_zero() {
  // Demonstrates ContractsLibrary pluggable `Script(treasury_hash)` locker
  // composing with PayChain's 2-of-3 multisig treasury via `withdraw-0`.
  let datum =
    VestingDatum {
      beneficiary: VerificationKey(employee_martin),
      locker: Script(treasury_hash),
      vesting: [VestedAsset { policy: #"", name: #"", total: 500_000_000 }],
      start_time: 1_000,
      end_time: 2_000,
      recovery_time: 3_000,
    }
  let tx =
    Transaction {
      ..placeholder,
      outputs: [
        Output {
          address: Address {
            payment_credential: Script(treasury_hash),
            stake_credential: None,
          },
          value: assets.from_lovelace(500_000_000),
          datum: NoDatum,
          reference_script: None,
        },
      ],
      withdrawals: [Pair(Script(treasury_hash), 0)],
      validity_range: interval.after(3_500),
      extra_signatories: [signer_ana, signer_lucia],
    }
  and {
    multisig.validate_multisig(board_signers(), 2, tx),
    linear.validate_cancel(datum, tx),
  }
}
