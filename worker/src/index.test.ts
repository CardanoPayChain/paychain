import {
  DEFAULT_V3_COST_MODEL_LIST,
  deserializeAddress,
  IFetcher,
  ISubmitter,
  MeshWallet,
  UTxO,
} from "@meshsdk/core";
import { beforeEach, describe, expect, it } from "vitest";

import worker, {
  type Employee,
  type Env,
  type PayrollBatch,
  resetMemoryStateForTests,
  type Treasury,
} from "./index.js";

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

async function makeTestWallet() {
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

function createMockChainProvider(
  utxosByAddress: Record<string, UTxO[]>,
): IFetcher & ISubmitter & { submittedTxs: string[] } {
  const submittedTxs: string[] = [];
  return {
    submittedTxs,
    async fetchAccountInfo() {
      return { active: false, balance: "0", rewards: "0", withdrawals: "0" };
    },
    async fetchAddressUTxOs(address: string) {
      return utxosByAddress[address] ?? [];
    },
    async fetchAddressTxs() {
      return [];
    },
    async fetchAssetAddresses() {
      return [];
    },
    async fetchAssetMetadata() {
      return {};
    },
    async fetchBlockInfo() {
      return {} as never;
    },
    async fetchCollectionAssets() {
      return { assets: [], next: null };
    },
    async fetchGovernanceProposal() {
      return {} as never;
    },
    async fetchProtocolParameters() {
      return TEST_PROTOCOL_PARAMS;
    },
    // MeshJS v2 TxBuilder also checks fetchCostModels when evaluating Plutus V3 scripts
    async fetchCostModels() {
      return [
        DEFAULT_V3_COST_MODEL_LIST,
        DEFAULT_V3_COST_MODEL_LIST,
        DEFAULT_V3_COST_MODEL_LIST,
      ];
    },
    async fetchTxInfo() {
      return {} as never;
    },
    async fetchUTxOs(hash: string) {
      for (const list of Object.values(utxosByAddress)) {
        const matches = list.filter((u) => u.input.txHash === hash);
        if (matches.length > 0) return matches;
      }
      return [];
    },
    async get() {
      return {};
    },
    async submitTx(txHex: string) {
      submittedTxs.push(txHex);
      return "ab".repeat(32);
    },
  } as IFetcher & ISubmitter & { submittedTxs: string[] };
}

async function callWorker<T>(
  env: Env,
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: T; headers: Headers }> {
  const res = await worker.fetch(
    new Request(`http://localhost:8787${path}`, {
      headers: { "Content-Type": "application/json" },
      ...init,
    }),
    env,
  );
  const body = (res.status === 204 ? null : await res.json()) as T;
  return { status: res.status, body, headers: res.headers };
}

describe("PayChain Cloudflare Worker API (frontend/src/lib/api.ts contract)", () => {
  beforeEach(() => {
    resetMemoryStateForTests();
  });

  it("handles CORS preflight and serves real Plutus V3 script addresses on GET /treasury", async () => {
    const preflight = await worker.fetch(
      new Request("http://localhost:8787/treasury", { method: "OPTIONS" }),
      {},
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("*");

    const { status, body } = await callWorker<Treasury>({}, "/treasury");
    expect(status).toBe(200);
    expect(body.threshold).toBe(2);
    expect(body.signers).toHaveLength(3);
    expect(body.scriptAddress.startsWith("addr_test1w")).toBe(true);
  });

  it("executes the full non-custodial flow: /employees -> /batches -> /payout-tx -> 2x /witness -> /submit", async () => {
    const ana = await makeTestWallet();
    const carlos = await makeTestWallet();
    const lucia = await makeTestWallet();
    const empMartin = await makeTestWallet();

    const utxosByAddress: Record<string, UTxO[]> = {};
    const mockProvider = createMockChainProvider(utxosByAddress);
    const env: Env = {
      CARDANO_NETWORK: "preprod",
      FEE_PAYER_ADDRESS: ana.address,
      __TEST_PROVIDER: mockProvider,
    };

    // 1. Configure real 2-of-3 board signer keys and read derived treasury address.
    const { body: configuredTreasury } = await callWorker<Treasury>(
      env,
      "/treasury/signers",
      {
        method: "PUT",
        body: JSON.stringify({
          threshold: 2,
          signers: [
            { name: "Ana López", role: "President", pkh: ana.pkh },
            { name: "Carlos Ruiz", role: "Treasurer", pkh: carlos.pkh },
            { name: "Lucía Gómez", role: "Accountant", pkh: lucia.pkh },
          ],
        }),
      },
    );

    // Seed mock chain UTxOs for the derived treasury script + Ana's collateral/fee UTxO.
    utxosByAddress[configuredTreasury.scriptAddress] = [
      {
        input: { txHash: "11".repeat(32), outputIndex: 0 },
        output: {
          address: configuredTreasury.scriptAddress,
          amount: [{ unit: "lovelace", quantity: "25000000000" }],
        },
      },
    ];
    utxosByAddress[ana.address] = [
      {
        input: { txHash: "22".repeat(32), outputIndex: 0 },
        output: {
          address: ana.address,
          amount: [{ unit: "lovelace", quantity: "20000000" }],
        },
      },
    ];

    // 2. POST /employees
    const { status: empStatus, body: savedEmp } = await callWorker<Employee>(
      env,
      "/employees",
      {
        method: "POST",
        body: JSON.stringify({
          name: "Martín Pérez",
          role: "Lead Engineer",
          address: empMartin.address,
          salary: 1500,
          asset: "ADA",
        }),
      },
    );
    expect(empStatus).toBe(201);

    // 3. POST /batches (base salary + ContractsLibrary vested bonus)
    const futureUnlock = new Date(Date.now() + 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const { status: batchStatus, body: createdBatch } =
      await callWorker<PayrollBatch>(env, "/batches", {
        method: "POST",
        body: JSON.stringify({
          period: "2026-12",
          createdAt: new Date().toISOString(),
          lines: [
            {
              employeeId: savedEmp.id,
              amount: 1500,
              asset: "ADA",
              bonus: { amount: 300, unlocksAt: futureUnlock },
            },
          ],
        }),
      });
    expect(batchStatus).toBe(201);
    expect(createdBatch.status).toBe("pending");

    // 4. POST /batches/:id/payout-tx (builds Plutus V3 unsigned tx spending treasury + locking vesting)
    const { status: payoutStatus, body: payoutRes } = await callWorker<{
      unsignedTx: string;
    }>(env, `/batches/${createdBatch.id}/payout-tx`, { method: "POST" });
    expect(payoutStatus).toBe(200);
    expect(payoutRes.unsignedTx.length).toBeGreaterThan(100);

    // Repeat call returns exact same cached unsignedTx so Signer 2 signs identical body
    const { body: payoutRes2 } = await callWorker<{ unsignedTx: string }>(
      env,
      `/batches/${createdBatch.id}/payout-tx`,
      { method: "POST" },
    );
    expect(payoutRes2.unsignedTx).toBe(payoutRes.unsignedTx);

    // Premature submit before 2-of-3 approvals must fail with 409
    const premature = await callWorker<{ error: string }>(
      env,
      `/batches/${createdBatch.id}/submit`,
      { method: "POST" },
    );
    expect(premature.status).toBe(409);

    // 5. Signer 1 (Ana) signs partially -> status stays "pending" (1/2)
    const anaSig = await ana.wallet.signTx(payoutRes.unsignedTx, true, true);
    const { status: w1Status, body: afterAna } = await callWorker<PayrollBatch>(
      env,
      `/batches/${createdBatch.id}/witness`,
      {
        method: "POST",
        body: JSON.stringify({ signedTx: anaSig, pkh: ana.pkh }),
      },
    );
    expect(w1Status).toBe(200);
    expect(afterAna.approvals).toEqual([ana.pkh]);
    expect(afterAna.status).toBe("pending");

    // 6. Signer 2 (Carlos) signs partially (CIP-30 witness-set CBOR) -> status becomes "approved" (2/2)
    const carlosWitness = await carlos.wallet.signTx(
      payoutRes.unsignedTx,
      true,
      false,
    );
    const { status: w2Status, body: afterCarlos } =
      await callWorker<PayrollBatch>(
        env,
        `/batches/${createdBatch.id}/witness`,
        {
          method: "POST",
          body: JSON.stringify({ signedTx: carlosWitness, pkh: carlos.pkh }),
        },
      );
    expect(w2Status).toBe(200);
    expect(afterCarlos.approvals).toEqual([ana.pkh, carlos.pkh]);
    expect(afterCarlos.status).toBe("approved");

    // 7. POST /batches/:id/submit -> submits assembled 2-of-3 signed tx and marks "executed"
    const { status: subStatus, body: subRes } = await callWorker<{
      txHash: string;
    }>(env, `/batches/${createdBatch.id}/submit`, { method: "POST" });
    expect(subStatus).toBe(200);
    expect(subRes.txHash).toBe("ab".repeat(32));
    expect(mockProvider.submittedTxs).toHaveLength(1);

    const { body: batchesAfter } = await callWorker<PayrollBatch[]>(
      env,
      "/batches",
    );
    const executed = batchesAfter.find((b) => b.id === createdBatch.id)!;
    expect(executed.status).toBe("executed");
    expect(executed.txHash).toBe("ab".repeat(32));

    // 8. Cron scheduled() syncs on-chain treasury txs into KV and serves them on GET /events
    mockProvider.fetchAddressTxs = async () => [
      {
        hash: "cd".repeat(32),
        index: 0,
        block: "ef".repeat(32),
        blockHeight: 100,
        blockTime: 1700000000,
        slot: "1000",
        fees: "200000",
        deposit: "0",
        size: 300,
        invalidBefore: "",
        invalidAfter: "",
        inputs: [],
        outputs: [],
      },
    ];
    await worker.scheduled({} as ScheduledController, env, {} as ExecutionContext);
    const { status: evStatus, body: events } = await callWorker<{ txHash: string }[]>(
      env,
      "/events",
    );
    expect(evStatus).toBe(200);
    expect(events.some((e) => e.txHash === "cd".repeat(32))).toBe(true);
  });
});
