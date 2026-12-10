import {
  DEFAULT_V3_COST_MODEL_LIST,
  deserializeAddress,
  MeshWallet,
  output,
  TxBuilder,
} from "@meshsdk/core";
import { vestingScriptAddress } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  dedupSigners,
  getBundledValidators,
  hasBundledBlueprint,
  mergePartialWitness,
  PayChainContract,
} from "./contract.js";

const bundled = hasBundledBlueprint();

const SIGNER_ANA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SIGNER_CARLOS = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const SIGNER_LUCIA = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

const TEST_PROTOCOL_PARAMS = {
  epoch: 1,
  minFeeA: 44,
  minFeeB: 155381,
  maxBlockSize: 90112,
  maxTxSize: 16384,
  maxBlockHeaderSize: 1100,
  keyDeposit: 2000000,
  poolDeposit: 500000000,
  decentralisation: 0,
  minPoolCost: "340000000",
  priceMem: 0.0577,
  priceStep: 0.0000721,
  maxTxExMem: "14000000",
  maxTxExSteps: "10000000000",
  maxBlockExMem: "62000000",
  maxBlockExSteps: "20000000000",
  maxValSize: 5000,
  collateralPercent: 150,
  maxCollateralInputs: 3,
  coinsPerUtxoSize: 4310,
  minFeeRefScriptCostPerByte: 15,
};

async function makeOfflineWallet() {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId: 0,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  const pkh = deserializeAddress(address).pubKeyHash.toLowerCase();
  return { wallet, address, pkh };
}

describe("PayChain off-chain", () => {
  it.runIf(bundled)("bundles both treasury and ContractsLibrary linear_vesting validators", () => {
    const { treasury, linearVesting } = getBundledValidators();
    expect(treasury.length).toBeGreaterThan(0);
    expect(linearVesting.length).toBeGreaterThan(0);
  });

  it.runIf(bundled)(
    "matches @contracts-library/meshjs canonical linear_vesting script hash & address",
    () => {
      const contract = new PayChainContract({ network: "preprod" });
      const vesting = contract.getVestingScripts();

      expect(vesting.scriptHash).toBe(
        "22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1",
      );
      expect(vesting.scriptAddress).toBe(vestingScriptAddress(0));
    },
  );

  it.runIf(bundled)(
    "derives deterministic 2-of-3 treasury scripts and deduplicates repeated signer keys",
    () => {
      const contract = new PayChainContract({ network: "preprod" });
      const canonical = contract.getTreasuryScripts({
        signers: [SIGNER_ANA, SIGNER_CARLOS, SIGNER_LUCIA],
        threshold: 2,
      });
      const withDuplicates = contract.getTreasuryScripts({
        signers: [SIGNER_ANA, SIGNER_ANA.toUpperCase(), SIGNER_CARLOS, SIGNER_LUCIA],
        threshold: 2,
      });

      expect(canonical.scriptHash).toMatch(/^[0-9a-f]{56}$/);
      expect(canonical.scriptAddress.startsWith("addr_test1w")).toBe(true);
      expect(withDuplicates.scriptHash).toBe(canonical.scriptHash);
      expect(withDuplicates.scriptAddress).toBe(canonical.scriptAddress);

      expect(() =>
        contract.getTreasuryScripts({
          signers: [SIGNER_ANA, SIGNER_ANA],
          threshold: 2,
        }),
      ).toThrow(/exceeds unique signers/);
    },
  );

  it.runIf(bundled)(
    "builds ContractsLibrary VestingDatum with employee beneficiary and treasury Script locker",
    async () => {
      const contract = new PayChainContract({ network: "preprod" });
      const emp = await makeOfflineWallet();
      const treasury = contract.getTreasuryScripts({
        signers: [SIGNER_ANA, SIGNER_CARLOS, SIGNER_LUCIA],
        threshold: 2,
      });
      const usdmPolicy = "11".repeat(28);
      const usdmUnit = usdmPolicy + "5553444d"; // "USDM"

      const datum = contract.buildBonusVestingDatum(treasury.scriptHash, emp.address, {
        lovelace: 2_000_000n,
        tokens: { [usdmUnit]: 500_000_000n },
        startTimeMs: 1_700_000_000_000,
        unlocksAtMs: 1_710_000_000_000,
      });

      expect(datum.beneficiary).toEqual({ kind: "key", hash: emp.pkh });
      expect(datum.locker).toEqual({ kind: "script", hash: treasury.scriptHash });
      expect(datum.vesting).toEqual([
        { policyId: "", assetName: "", total: 2_000_000n },
        { policyId: usdmPolicy, assetName: "5553444d", total: 500_000_000n },
      ]);
      expect(datum.recoveryTime).toBeGreaterThan(datum.endTime);
    },
  );

  it("merges CIP-30 witness sets and full signed txs, verifying Ed25519 signers and rejecting wrong-body witnesses", async () => {
    const ana = await makeOfflineWallet();
    const carlos = await makeOfflineWallet();
    const recipient = await makeOfflineWallet();

    const builder = new TxBuilder({
      network: "preprod",
      params: TEST_PROTOCOL_PARAMS,
      costModels: [
        DEFAULT_V3_COST_MODEL_LIST,
        DEFAULT_V3_COST_MODEL_LIST,
        DEFAULT_V3_COST_MODEL_LIST,
      ],
    });

    const payerSnapshot = {
      changeAddress: ana.address,
      utxos: [
        {
          input: { txHash: "aa".repeat(32), outputIndex: 0 },
          output: {
            address: ana.address,
            amount: [{ unit: "lovelace", quantity: "50000000" }],
          },
        },
      ],
    };

    const built = await builder.build(
      [
        output({
          address: recipient.address,
          value: { lovelace: 5_000_000n },
        }),
      ],
      { payer: payerSnapshot, extraKeyWitnesses: 1 },
    );

    // Ana signs returning full tx CBOR (`BrowserWallet.signTx(tx, true)` default).
    const anaSignedFullTx = await ana.wallet.signTx(built.tx, true, true);
    const afterAna = await mergePartialWitness(built.tx, anaSignedFullTx);
    expect(afterAna.txHash).toBe(built.txHash);
    expect(afterAna.verifiedSigners).toContain(ana.pkh);

    // Carlos signs returning a raw CIP-30 TransactionWitnessSet CBOR (`returnFullTx = false`).
    const carlosWitnessSet = await carlos.wallet.signTx(built.tx, true, false);
    const afterBoth = await mergePartialWitness(afterAna.mergedTxHex, carlosWitnessSet);
    expect(afterBoth.txHash).toBe(built.txHash);
    expect(afterBoth.verifiedSigners).toEqual(
      expect.arrayContaining([ana.pkh, carlos.pkh]),
    );

    // Build a different tx body and confirm its signature is rejected when merged onto `built.tx`.
    const otherTx = await builder.build(
      [
        output({
          address: recipient.address,
          value: { lovelace: 9_000_000n },
        }),
      ],
      { payer: payerSnapshot },
    );
    const wrongSigned = await carlos.wallet.signTx(otherTx.tx, true, true);
    await expect(mergePartialWitness(built.tx, wrongSigned)).rejects.toThrow(
      /does not match batch unsignedTx hash/,
    );
  });

  it("validates 56-hex-char PKH format in dedupSigners", () => {
    expect(() => dedupSigners(["pkh_not_hex"])).toThrow(/Invalid signer payment key hash/);
  });
});
