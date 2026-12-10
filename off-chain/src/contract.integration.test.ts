import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { deserializeAddress, MeshWallet, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  hasBundledBlueprint,
  mergePartialWitness,
  PayChainContract,
  sumUtxoBalances,
} from "./contract.js";
import { resolveNetwork } from "./node.js";

// End-to-end integration test on a live Yaci DevKit local chain:
//  1. Fund a 2-of-3 Multisig Treasury (Ana, Carlos, Lucía).
//  2. Build an atomic payroll batch paying base salaries to Martín & Sofía
//     plus locking a vested bonus for Martín into ContractsLibrary `linear_vesting`.
//  3. Collect 2 partial witnesses (Ana & Carlos) via `mergePartialWitness` and submit.
//  4. Verify employee payouts, continuing treasury balance, and Martín claiming
//     his vested bonus on-chain from `linear_vesting`.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("PayChain round-trip on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error(
        "Devnet is live but no bundled blueprint — build the on-chain component first.",
      );
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function poll<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  tries = 60,
  ms = 1000,
): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("timed out waiting for the devnet to reach the expected state");
}

async function confirmed(
  provider: YaciProvider,
  txHash: string,
  tries = 60,
  ms = 1000,
): Promise<void> {
  for (let i = 0; i < tries; i++) {
    try {
      const utxos = await provider.fetchUTxOs(txHash);
      if (utxos.length > 0) return;
    } catch {
      // not indexed yet
    }
    await wait(ms);
  }
  throw new Error(`tx ${txHash} was not confirmed on the devnet in time`);
}

async function makeDevnetActor(provider: YaciProvider) {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  const pkh = deserializeAddress(address).pubKeyHash.toLowerCase();
  return { wallet, words, address, pkh };
}

(canRun ? describe : describe.skip)("PayChain round-trip on a Yaci devnet", () => {
  it("executes a 2-of-3 multisig payroll batch + ContractsLibrary bonus vesting & claim", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);

    const ana = await makeDevnetActor(provider);
    const carlos = await makeDevnetActor(provider);
    const lucia = await makeDevnetActor(provider);
    const martin = await makeDevnetActor(provider);
    const sofia = await makeDevnetActor(provider);

    // Fund Ana (treasury depositor + collateral/fee payer) and Martín (for claiming bonus).
    await provider.addressTopup(ana.address, "10");
    await provider.addressTopup(ana.address, "30000");
    await provider.addressTopup(martin.address, "10");

    await poll(
      () => provider.fetchAddressUTxOs(ana.address),
      (utxos) => utxos.length >= 2,
    );
    await poll(
      () => provider.fetchAddressUTxOs(martin.address),
      (utxos) => utxos.length >= 1,
    );

    const network = await resolveNetwork(
      {
        network: "preprod",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
      },
      provider,
    );

    const contract = new PayChainContract({
      provider,
      network,
      wallet: ana.wallet,
    });

    const treasuryConfig = {
      signers: [ana.pkh, carlos.pkh, lucia.pkh],
      threshold: 2,
    };

    // 1. Deposit 25,000 ADA into the 2-of-3 Multisig Treasury.
    const fundTx = await contract.fundTreasury(treasuryConfig, {
      lovelace: 25_000_000_000n,
    });
    await fundTx.sign();
    await fundTx.submit();
    await confirmed(provider, fundTx.txHash);

    // Query latest block timestamp so vesting schedule matches the devnet's clock.
    const latestBlock = await provider.get("blocks/latest");
    const chainNowMs = Number(latestBlock.time) * 1000;

    // 2. Build batch payout:
    //    - Martín: 1,200 ADA salary + 500 ADA vested bonus (already unlocked at chainNowMs - 2000)
    //    - Sofía:  1,000 ADA salary
    //    - Treasury remainder: 22,300 ADA returned to treasury script
    const { built: payoutBuilt, vestingDatums } = await contract.buildPayoutTx(
      treasuryConfig,
      {
        batchId: "b-2026-12",
        payments: [
          {
            address: martin.address,
            lovelace: 1_200_000_000n,
            bonus: {
              lovelace: 500_000_000n,
              startTimeMs: chainNowMs - 10_000,
              unlocksAtMs: chainNowMs - 2_000,
              recoveryTimeMs: chainNowMs + 86_400_000,
            },
          },
          {
            address: sofia.address,
            lovelace: 1_000_000_000n,
          },
        ],
      },
      {
        approvingSigners: [ana.pkh, carlos.pkh],
        payer: ana.wallet,
      },
    );

    // 3. Collect partial witnesses from Ana & Carlos (Lucía does not sign -> 2 of 3).
    const anaSig = await ana.wallet.signTx(payoutBuilt.tx, true, true);
    const step1 = await mergePartialWitness(payoutBuilt.tx, anaSig);
    const carlosSig = await carlos.wallet.signTx(payoutBuilt.tx, true, false);
    const step2 = await mergePartialWitness(step1.mergedTxHex, carlosSig);

    expect(step2.verifiedSigners).toEqual(
      expect.arrayContaining([ana.pkh, carlos.pkh]),
    );

    const payoutTxHash = await provider.submitTx(step2.mergedTxHex);
    await confirmed(provider, payoutTxHash);

    // Verify Sofía received 1,000 ADA and treasury retained 22,300 ADA.
    const sofiaUtxos = await provider.fetchAddressUTxOs(sofia.address);
    expect(sumUtxoBalances(sofiaUtxos).lovelace).toBe(1_000_000_000n);

    const treasuryAfter = await contract.getTreasuryState(treasuryConfig);
    expect(treasuryAfter.lovelace).toBe(22_300_000_000n);

    // 4. Martín claims his 500 ADA bonus from ContractsLibrary `linear_vesting`.
    const vestingScripts = contract.getVestingScripts();
    const payoutUtxos = await provider.fetchUTxOs(payoutTxHash);
    const vestingUtxo = payoutUtxos.find(
      (u) => u.output.address === vestingScripts.scriptAddress,
    );
    expect(vestingUtxo, "payout tx must create a linear_vesting output").toBeDefined();

    const blockBeforeClaim = await provider.get("blocks/latest");
    const claimTx = await contract.claimVestedBonus({
      vestingUtxo: vestingUtxo!,
      datum: vestingDatums[0]!.datum,
      validFromMs: Number(blockBeforeClaim.time) * 1000,
      payer: martin.wallet,
    });
    await claimTx.sign();
    await claimTx.submit();
    await confirmed(provider, claimTx.txHash);

    const martinUtxos = await provider.fetchAddressUTxOs(martin.address);
    // 10 ADA faucet + 1,200 ADA salary + 500 ADA claimed bonus - claim tx fee (~0.3 ADA)
    expect(sumUtxoBalances(martinUtxos).lovelace).toBeGreaterThan(1_709_000_000n);
  }, 240_000);
});
