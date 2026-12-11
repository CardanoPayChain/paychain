import {
  applyCborEncoding,
  applyParamsToScript,
  builtinByteString,
  BuiltTx,
  Data,
  deserializeAddress,
  IFetcher,
  integer,
  ISubmitter,
  list,
  mConStr0,
  mConStr1,
  NetworkInput,
  output,
  resolveScriptHash,
  resolveTxHash,
  serializeRewardAddress,
  signedKeyHashes,
  spend,
  stringToHex,
  TxBuilder,
  TxWallet,
  UTxO,
  validity,
} from "@meshsdk/core";
import {
  addVKeyWitnessesToTransaction,
  addVKeyWitnessSetToTransaction,
  Transaction,
} from "@meshsdk/core-cst";
import blakejs from "blakejs";
import {
  authorizationParts,
  cancelParts,
  claimParts,
  lockParts,
  sortVestingBundle,
  type VestedAsset,
  type VestingDatum,
} from "@contracts-library/meshjs";

import { bundledBlueprint } from "./blueprint.generated.js";

// Core, runtime-agnostic bindings for PayChain (Multisig Treasury + Batch
// Payroll + ContractsLibrary Linear Bonus Vesting). Contains zero Node-only
// imports (`node:fs`, `dotenv`), so it runs identically in Cloudflare Workers,
// browsers, and Node.js.

export const LANGUAGE_VERSION = "V3" as const;
export const DEFAULT_MIN_UTXO_LOVELACE = 2_000_000n;
export const DEFAULT_RECOVERY_GRACE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

export type PayChainValidators = {
  /** Compiled code of `treasury.treasury.spend` (parameterized by signers, threshold). */
  treasury: string;
  /** Compiled code of `linear_vesting.linear_vesting.spend` (ContractsLibrary). */
  linearVesting: string;
};

export type TreasuryConfig = {
  /** Authorized 28-byte payment key hashes (56 lowercase hex chars each). */
  signers: string[];
  /** Minimum distinct authorized signers required (1 <= threshold <= unique(signers).length). */
  threshold: number;
};

export type TreasuryScripts = {
  signers: string[];
  threshold: number;
  scriptCbor: string;
  scriptHash: string;
  scriptAddress: string;
  rewardAddress: string;
};

export type VestingScripts = {
  scriptCbor: string;
  scriptHash: string;
  scriptAddress: string;
};

/** Value map passed to MeshJS `output({ value })`: `{ lovelace?: bigint, [unit]: bigint }`. */
export type ValueMap = { lovelace?: bigint } & Record<string, bigint>;

export type BonusScheduleInput = {
  /** Lovelace to lock in ContractsLibrary linear vesting (optional if tokens provided). */
  lovelace?: bigint;
  /** Native tokens (unit = policyId + assetNameHex) to lock in linear vesting. */
  tokens?: Record<string, bigint>;
  /** POSIX ms when linear vesting begins. */
  startTimeMs: number;
  /** POSIX ms when 100% of the bonus is unlocked (`bonus.unlocksAt`). */
  unlocksAtMs: number;
  /** POSIX ms (> unlocksAtMs) when the multisig treasury may recover unclaimed funds. */
  recoveryTimeMs?: number;
};

export type PayoutRecipient = {
  /** Employee bech32 payment address. */
  address: string;
  /** Direct base salary in lovelace. */
  lovelace?: bigint;
  /** Direct base salary in native tokens (e.g. USDM unit -> base amount). */
  tokens?: Record<string, bigint>;
  /** Optional bonus locked into ContractsLibrary's `linear_vesting` validator. */
  bonus?: BonusScheduleInput;
};

export type PayoutBatchSpec = {
  /** Payroll batch identifier recorded on-chain in the `Payout { batch_id }` redeemer. */
  batchId: string;
  /** Individual employee salary & bonus lines. */
  payments: PayoutRecipient[];
};

export type BuildPayoutOptions = {
  /**
   * Distinct PKHs from `treasury.signers` that will co-sign this transaction.
   * Defaults to the first `treasury.threshold` unique signers.
   */
  approvingSigners?: string[];
  /**
   * Who provides collateral and network fees (a `TxWallet` or a signer's bech32
   * address string). Defaults to `contract.wallet`.
   */
  payer?: TxWallet | string;
  /** Optional explicit treasury UTxOs (otherwise fetched from `provider`). */
  treasuryUtxos?: UTxO[];
  /** Optional transaction upper validity bound (POSIX ms) so async signers have time to co-sign. */
  validUntilMs?: number;
  /** Minimum lovelace attached to token-only or continuing treasury outputs. */
  minUtxoLovelace?: bigint;
};

export type PayChainProvider = IFetcher & ISubmitter;

export type PayChainContractInput = {
  provider?: PayChainProvider;
  network: NetworkInput;
  wallet?: TxWallet;
  validators?: PayChainValidators;
};

/** Match validator title by `<validator>.<purpose>` suffix. */
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const validator = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(
      `Validator "${suffix}" not found in blueprint. Available: ${known}`,
    );
  }
  return validator.compiledCode;
}

export function getPayChainValidators(blueprint: Blueprint): PayChainValidators {
  return {
    treasury: findValidator(blueprint, "treasury.spend"),
    linearVesting: findValidator(blueprint, "linear_vesting.spend"),
  };
}

export { bundledBlueprint };

export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

export function getBundledValidators(): PayChainValidators {
  if (bundledBlueprint === null) {
    throw new Error(
      "No blueprint was bundled into this build. Run `just build-on-chain` " +
        "followed by `just build-off-chain`, or pass `validators` explicitly.",
    );
  }
  return getPayChainValidators(bundledBlueprint);
}

/** Normalize and deduplicate 28-byte verification key hashes, preserving order. */
export function dedupSigners(signers: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of signers) {
    const pkh = raw.trim().toLowerCase();
    if (!/^[0-9a-f]{56}$/.test(pkh)) {
      throw new Error(
        `Invalid signer payment key hash "${raw}": expected 56 hex chars (28-byte blake2b-224).`,
      );
    }
    if (!seen.has(pkh)) {
      seen.add(pkh);
      out.push(pkh);
    }
  }
  return out;
}

/** `Payout { batch_id }` redeemer (`Constr 0 [batchIdHex]`). */
export function payoutRedeemer(batchId: string): Data {
  return mConStr0([stringToHex(batchId)]);
}

/** `Transfer` redeemer (`Constr 1 []`). */
export function transferRedeemer(): Data {
  return mConStr1([]);
}

/**
 * Merge a partial signature — either a CIP-30 `TransactionWitnessSet` CBOR hex
 * (`wallet.signTx(tx, true)`) or a full `Transaction` CBOR hex (`MeshWallet.signTx`) —
 * onto `baseTxHex` without mutating the transaction body bytes, and return the
 * merged transaction together with all cryptographically verified signer PKHs.
 */
export async function mergePartialWitness(
  baseTxHex: string,
  witnessOrSignedTxHex: string,
): Promise<{ mergedTxHex: string; txHash: string; verifiedSigners: string[] }> {
  const cleanBase = baseTxHex.trim();
  const cleanAddition = witnessOrSignedTxHex.trim();
  const expectedTxHash = resolveTxHash(cleanBase);

  let mergedTxHex: string;
  let parsedAsFullTx = false;
  try {
    const fullTx = Transaction.fromCbor(cleanAddition as never);
    // `Transaction.fromCbor` succeeds only on a valid 4-element transaction array.
    const candidateHash = resolveTxHash(cleanAddition);
    if (candidateHash !== expectedTxHash) {
      throw new Error(
        `Signed transaction body hash (${candidateHash}) does not match batch unsignedTx hash (${expectedTxHash}).`,
      );
    }
    const vkeys = fullTx.witnessSet().vkeys()?.values() ?? [];
    mergedTxHex = addVKeyWitnessesToTransaction(cleanBase, vkeys);
    parsedAsFullTx = true;
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes("does not match batch unsignedTx hash")
    ) {
      throw err;
    }
    parsedAsFullTx = false;
    mergedTxHex = addVKeyWitnessSetToTransaction(cleanBase, cleanAddition);
  }

  // Ensure the body hash is byte-for-byte unchanged after witness splicing.
  const finalHash = resolveTxHash(mergedTxHex);
  if (!parsedAsFullTx && finalHash !== expectedTxHash) {
    throw new Error(
      `Witness merge altered transaction hash (${finalHash} !== ${expectedTxHash}).`,
    );
  }

  // Extract signer key hashes in pure JS (avoids libsodium WebAssembly.instantiate in Cloudflare Workers).
  const mergedTx = Transaction.fromCbor(mergedTxHex as never);
  const vkeys = mergedTx.witnessSet().vkeys()?.values() ?? [];
  const verifiedSigners = Array.from(
    new Set(
      vkeys.map((w) =>
        blakejs.blake2bHex(Buffer.from(String(w.vkey()), "hex"), undefined, 28).toLowerCase(),
      ),
    ),
  );

  return { mergedTxHex, txHash: expectedTxHash, verifiedSigners };
}

/** Sum lovelace and native tokens across a list of UTxOs. */
export function sumUtxoBalances(utxos: readonly UTxO[]): {
  lovelace: bigint;
  tokens: Record<string, bigint>;
} {
  let lovelace = 0n;
  const tokens: Record<string, bigint> = {};
  for (const u of utxos) {
    for (const a of u.output.amount) {
      const qty = BigInt(a.quantity);
      if (a.unit === "lovelace") {
        lovelace += qty;
      } else {
        tokens[a.unit] = (tokens[a.unit] ?? 0n) + qty;
      }
    }
  }
  return { lovelace, tokens };
}

export class PayChainContract {
  readonly provider?: PayChainProvider;
  readonly wallet?: TxWallet;
  readonly builder: TxBuilder;
  private readonly treasuryCompiledCode: string;
  private readonly linearVestingCompiledCode: string;

  constructor(input: PayChainContractInput) {
    this.provider = input.provider;
    this.wallet = input.wallet;
    this.builder = new TxBuilder({
      network: input.network,
      ...(input.provider ? { provider: input.provider } : {}),
    });
    const validators = input.validators ?? getBundledValidators();
    this.treasuryCompiledCode = validators.treasury;
    this.linearVestingCompiledCode = validators.linearVesting;
  }

  private get networkId(): 0 | 1 {
    return this.builder.network.networkId;
  }

  /**
   * Derive the parameterized Plutus V3 script, script hash, spending address,
   * and `withdraw-0` reward address for an M-of-N multisig treasury.
   * Pure and synchronous: needs no wallet or provider connection.
   */
  getTreasuryScripts(config: TreasuryConfig): TreasuryScripts {
    const unique = dedupSigners(config.signers);
    if (!Number.isInteger(config.threshold) || config.threshold <= 0) {
      throw new Error(`Invalid threshold ${config.threshold}: must be >= 1.`);
    }
    if (config.threshold > unique.length) {
      throw new Error(
        `Invalid threshold ${config.threshold}: exceeds unique signers (${unique.length}).`,
      );
    }

    const scriptCbor = applyParamsToScript(
      this.treasuryCompiledCode,
      [list(unique.map((pkh) => builtinByteString(pkh))), integer(config.threshold)],
      "JSON",
    );
    const scriptHash = resolveScriptHash(scriptCbor, LANGUAGE_VERSION);
    const scriptAddress = this.builder.scriptAddress({
      code: scriptCbor,
      version: LANGUAGE_VERSION,
    });
    const rewardAddress = serializeRewardAddress(scriptHash, true, this.networkId);

    return {
      signers: unique,
      threshold: config.threshold,
      scriptCbor,
      scriptHash,
      scriptAddress,
      rewardAddress,
    };
  }

  /**
   * Derive the ContractsLibrary `linear_vesting` script CBOR, hash, and address
   * from the bundled blueprint. Matches `@contracts-library/meshjs` (`22de5b9b…`).
   */
  getVestingScripts(): VestingScripts {
    const scriptCbor = applyCborEncoding(this.linearVestingCompiledCode);
    const scriptHash = resolveScriptHash(scriptCbor, LANGUAGE_VERSION);
    const scriptAddress = this.builder.scriptAddress({
      code: scriptCbor,
      version: LANGUAGE_VERSION,
    });
    return { scriptCbor, scriptHash, scriptAddress };
  }

  /** Query all UTxOs and summed balances sitting at the multisig treasury address. */
  async getTreasuryState(config: TreasuryConfig): Promise<{
    scripts: TreasuryScripts;
    utxos: UTxO[];
    lovelace: bigint;
    tokens: Record<string, bigint>;
  }> {
    if (!this.provider) {
      throw new Error("A chain provider is required to query treasury UTxOs.");
    }
    const scripts = this.getTreasuryScripts(config);
    const utxos = await this.provider.fetchAddressUTxOs(scripts.scriptAddress);
    const { lovelace, tokens } = sumUtxoBalances(utxos);
    return { scripts, utxos, lovelace, tokens };
  }

  /** Build an unsigned transaction that deposits ADA / tokens into the multisig treasury. */
  async fundTreasury(
    config: TreasuryConfig,
    value: ValueMap,
    options?: { payer?: TxWallet | string },
  ): Promise<BuiltTx> {
    const payer = options?.payer ?? this.wallet;
    if (!payer) throw new Error("A payer wallet or address is required to fund the treasury.");
    const { scriptAddress } = this.getTreasuryScripts(config);
    return this.builder.build(
      [
        output({
          address: scriptAddress,
          value,
          label: "treasuryDeposit",
        }),
      ],
      { payer },
    );
  }

  /**
   * Construct a `VestingDatum` compatible with ContractsLibrary `linear_vesting`
   * for an employee bonus, setting the employee key as `beneficiary` and the
   * 2-of-3 multisig treasury script itself as `locker`.
   */
  buildBonusVestingDatum(
    treasuryScriptHash: string,
    employeeAddress: string,
    bonus: BonusScheduleInput,
  ): VestingDatum {
    const { pubKeyHash } = deserializeAddress(employeeAddress);
    if (!pubKeyHash) {
      throw new Error(
        `Employee address ${employeeAddress} does not carry a payment key hash for vesting beneficiary.`,
      );
    }

    const bundle: VestedAsset[] = [];
    if (bonus.lovelace && bonus.lovelace > 0n) {
      bundle.push({ policyId: "", assetName: "", total: bonus.lovelace });
    }
    for (const [unit, qty] of Object.entries(bonus.tokens ?? {})) {
      if (qty <= 0n) continue;
      if (unit.length < 56) {
        throw new Error(`Invalid native token unit "${unit}": expected 56-char policyId + assetNameHex.`);
      }
      bundle.push({
        policyId: unit.slice(0, 56),
        assetName: unit.slice(56),
        total: qty,
      });
    }
    if (bundle.length === 0) {
      throw new Error("Bonus schedule must lock at least one positive asset amount.");
    }

    const recoveryTime =
      bonus.recoveryTimeMs ?? bonus.unlocksAtMs + DEFAULT_RECOVERY_GRACE_MS;

    return {
      beneficiary: { kind: "key", hash: pubKeyHash.toLowerCase() },
      locker: { kind: "script", hash: treasuryScriptHash.toLowerCase() },
      vesting: sortVestingBundle(bundle),
      startTime: bonus.startTimeMs,
      endTime: bonus.unlocksAtMs,
      recoveryTime,
    };
  }

  /**
   * Build an atomic, non-custodial payroll payout transaction from the M-of-N
   * multisig treasury:
   *  1. Spends treasury UTxOs with `Payout { batch_id }` redeemer.
   *  2. Pays direct salaries (`ADA` and/or native tokens such as `USDM`) to employees.
   *  3. Locks vested bonuses into ContractsLibrary's `linear_vesting` validator
   *     via `@contracts-library/meshjs` `lockParts`.
   *  4. Sends all remaining treasury ADA & native tokens back to `treasury.scriptAddress`.
   *  5. Requires signatures from `approvingSigners` (`>= threshold` distinct board PKHs).
   */
  async buildPayoutTx(
    treasuryConfig: TreasuryConfig,
    batch: PayoutBatchSpec,
    options: BuildPayoutOptions = {},
  ): Promise<{
    built: BuiltTx;
    treasury: TreasuryScripts;
    approvingSigners: string[];
    vestingDatums: { address: string; datum: VestingDatum }[];
  }> {
    const payer = options.payer ?? this.wallet;
    if (!payer) {
      throw new Error(
        "A payer (wallet or signer bech32 address) is required for collateral and tx fees.",
      );
    }
    if (batch.payments.length === 0) {
      throw new Error("Payroll batch must contain at least one recipient payment.");
    }

    const treasury = this.getTreasuryScripts(treasuryConfig);
    const minLovelace = options.minUtxoLovelace ?? DEFAULT_MIN_UTXO_LOVELACE;

    const rawApprovers = options.approvingSigners
      ? dedupSigners(options.approvingSigners)
      : treasury.signers.slice(0, treasury.threshold);

    for (const pkh of rawApprovers) {
      if (!treasury.signers.includes(pkh)) {
        throw new Error(
          `Approving signer ${pkh} is not a configured member of this treasury.`,
        );
      }
    }
    if (rawApprovers.length < treasury.threshold) {
      throw new Error(
        `Need at least ${treasury.threshold} distinct approving signers; got ${rawApprovers.length}.`,
      );
    }

    const treasuryUtxos =
      options.treasuryUtxos ??
      (this.provider
        ? await this.provider.fetchAddressUTxOs(treasury.scriptAddress)
        : undefined);

    if (!treasuryUtxos || treasuryUtxos.length === 0) {
      throw new Error(
        `No UTxOs found at treasury script address ${treasury.scriptAddress}. Fund the treasury first.`,
      );
    }

    // Track exact ADA & native token outflows so 100% of remaining treasury
    // balance returns to `treasury.scriptAddress` (never leaked to fee payer).
    let requiredLovelace = 0n;
    const requiredTokens: Record<string, bigint> = {};
    const addTokenReq = (unit: string, qty: bigint) => {
      if (qty > 0n) requiredTokens[unit] = (requiredTokens[unit] ?? 0n) + qty;
    };

    const paymentOutputs: ReturnType<typeof output>[] = [];
    const vestingPartsList: ReturnType<typeof lockParts>[] = [];
    const vestingDatums: { address: string; datum: VestingDatum }[] = [];

    for (const item of batch.payments) {
      const hasDirectTokens = Object.values(item.tokens ?? {}).some((q) => q > 0n);
      const directLovelace =
        (item.lovelace ?? 0n) > 0n
          ? item.lovelace!
          : hasDirectTokens
            ? minLovelace
            : 0n;

      if (directLovelace > 0n || hasDirectTokens) {
        const value: ValueMap = { lovelace: directLovelace };
        requiredLovelace += directLovelace;
        for (const [unit, qty] of Object.entries(item.tokens ?? {})) {
          if (qty > 0n) {
            value[unit] = qty;
            addTokenReq(unit, qty);
          }
        }
        paymentOutputs.push(
          output({
            address: item.address,
            value,
            label: "salaryPayout",
          }),
        );
      }

      if (item.bonus) {
        const datum = this.buildBonusVestingDatum(
          treasury.scriptHash,
          item.address,
          item.bonus,
        );
        vestingDatums.push({ address: item.address, datum });

        // `@contracts-library/meshjs` floors ADA in the vesting UTxO to `minLovelace`.
        const lockedAda =
          item.bonus.lovelace && item.bonus.lovelace > minLovelace
            ? item.bonus.lovelace
            : minLovelace;
        requiredLovelace += lockedAda;
        for (const [unit, qty] of Object.entries(item.bonus.tokens ?? {})) {
          addTokenReq(unit, qty);
        }

        vestingPartsList.push(
          lockParts({
            datum,
            networkId: this.networkId,
            minUtxoLovelace: minLovelace,
          }),
        );
      }
    }

    // Select treasury UTxOs until all required ADA & tokens are covered.
    const selectedTreasuryUtxos: UTxO[] = [];
    let accLovelace = 0n;
    const accTokens: Record<string, bigint> = {};
    const coversRequirements = () => {
      if (accLovelace < requiredLovelace) return false;
      for (const [unit, reqQty] of Object.entries(requiredTokens)) {
        if ((accTokens[unit] ?? 0n) < reqQty) return false;
      }
      return true;
    };

    for (const u of treasuryUtxos) {
      selectedTreasuryUtxos.push(u);
      for (const a of u.output.amount) {
        const qty = BigInt(a.quantity);
        if (a.unit === "lovelace") accLovelace += qty;
        else accTokens[a.unit] = (accTokens[a.unit] ?? 0n) + qty;
      }
      if (coversRequirements()) break;
    }

    if (!coversRequirements()) {
      throw new Error(
        `Insufficient treasury balance for batch ${batch.batchId}: need ${requiredLovelace} lovelace, have ${accLovelace} lovelace.`,
      );
    }

    const remLovelace = accLovelace - requiredLovelace;
    const remTokens: Record<string, bigint> = {};
    for (const [unit, heldQty] of Object.entries(accTokens)) {
      const left = heldQty - (requiredTokens[unit] ?? 0n);
      if (left > 0n) remTokens[unit] = left;
    }
    const hasRemTokens = Object.keys(remTokens).length > 0;

    // Return remaining treasury funds back to the immutable parameterized treasury script.
    const treasuryChangeParts =
      remLovelace > 0n || hasRemTokens
        ? [
            output({
              address: treasury.scriptAddress,
              value: {
                lovelace: remLovelace >= minLovelace ? remLovelace : minLovelace,
                ...remTokens,
              },
              label: "treasuryContinuing",
            }),
          ]
        : [];

    const redeemerData = payoutRedeemer(batch.batchId);
    const treasurySpendParts = selectedTreasuryUtxos.map((utxo) =>
      spend.plutus({
        utxo,
        script: { code: treasury.scriptCbor, version: LANGUAGE_VERSION },
        redeemer: { data: redeemerData },
        label: "treasuryInput",
      }),
    );

    const signerAuthParts = rawApprovers.map((pkh) =>
      authorizationParts({ kind: "key", hash: pkh }, undefined),
    );

    const validityParts =
      options.validUntilMs !== undefined
        ? [validity({ until: options.validUntilMs })]
        : [];

    const built = await this.builder.build(
      [
        ...treasurySpendParts,
        ...paymentOutputs,
        ...vestingPartsList,
        ...treasuryChangeParts,
        ...signerAuthParts,
        ...validityParts,
      ],
      { payer },
    );

    return {
      built,
      treasury,
      approvingSigners: rawApprovers,
      vestingDatums,
    };
  }

  /**
   * Build an unsigned transaction allowing an employee (`datum.beneficiary`)
   * to claim unlocked bonus funds from ContractsLibrary `linear_vesting`.
   */
  async claimVestedBonus(params: {
    vestingUtxo: UTxO;
    datum: VestingDatum;
    validFromMs: number;
    payer?: TxWallet | string;
    minUtxoLovelace?: bigint;
  }): Promise<BuiltTx> {
    const payer = params.payer ?? this.wallet;
    if (!payer) throw new Error("A payer wallet or address is required to claim vested bonus.");
    // Align `validFromMs` to the network's slot boundary so on-chain POSIX comparison matches.
    const alignedValidFrom = this.builder.timeAt(
      this.builder.slotAt(params.validFromMs, "up"),
    );
    return this.builder.build(
      [
        claimParts({
          vestingUtxo: params.vestingUtxo,
          datum: params.datum,
          validFrom: alignedValidFrom,
          minUtxoLovelace: params.minUtxoLovelace,
        }),
      ],
      { payer },
    );
  }

  /**
   * Recover an unclaimed bonus after `datum.recoveryTime` back to the multisig
   * treasury, invoking the treasury's `withdraw` handler via ContractsLibrary's
   * `withdraw-0` `Script` authorizer pattern.
   */
  async cancelExpiredBonus(params: {
    treasuryConfig: TreasuryConfig;
    vestingUtxo: UTxO;
    datum: VestingDatum;
    validFromMs: number;
    approvingSigners?: string[];
    payer?: TxWallet | string;
  }): Promise<BuiltTx> {
    const payer = params.payer ?? this.wallet;
    if (!payer) throw new Error("A payer wallet or address is required to cancel expired bonus.");
    const treasury = this.getTreasuryScripts(params.treasuryConfig);
    const approvers = params.approvingSigners
      ? dedupSigners(params.approvingSigners)
      : treasury.signers.slice(0, treasury.threshold);
    if (approvers.length < treasury.threshold) {
      throw new Error(`Need at least ${treasury.threshold} distinct signers to recover bonus.`);
    }

    const alignedValidFrom = this.builder.timeAt(
      this.builder.slotAt(params.validFromMs, "up"),
    );

    const { lovelace, tokens } = sumUtxoBalances([params.vestingUtxo]);

    return this.builder.build(
      [
        cancelParts({
          vestingUtxo: params.vestingUtxo,
          datum: params.datum,
          validFrom: alignedValidFrom,
          authorizer: {
            scriptCbor: treasury.scriptCbor,
            version: LANGUAGE_VERSION,
            redeemer: transferRedeemer(),
          },
        }),
        output({
          address: treasury.scriptAddress,
          value: { lovelace, ...tokens },
          label: "treasuryRecoveredBonus",
        }),
        ...approvers.map((pkh) => authorizationParts({ kind: "key", hash: pkh }, undefined)),
      ],
      { payer },
    );
  }
}
