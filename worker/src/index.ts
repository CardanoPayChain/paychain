import {
  BlockfrostProvider,
  customNetwork,
  NetworkInput,
  YaciProvider,
} from "@meshsdk/core";
import {
  dedupSigners,
  mergePartialWitness,
  PayChainContract,
  PayChainProvider,
  PayoutRecipient,
} from "paychain-off-chain";

// Types mirrored verbatim from `frontend/src/lib/types.ts` and `frontend/src/lib/api.ts`
export type Asset = "ADA" | "USDM";

export interface Signer {
  name: string;
  role: string;
  pkh: string;
}

export interface Employee {
  id: string;
  name: string;
  role: string;
  address: string;
  salary: number;
  asset: Asset;
}

export type BatchStatus = "pending" | "approved" | "executed";

export interface PayrollLine {
  employeeId: string;
  amount: number;
  asset: Asset;
  bonus?: { amount: number; unlocksAt: string };
}

export interface PayrollBatch {
  id: string;
  period: string;
  createdAt: string;
  status: BatchStatus;
  lines: PayrollLine[];
  approvals: string[];
  txHash?: string;
  executedAt?: string;
}

export interface Treasury {
  name: string;
  scriptAddress: string;
  threshold: number;
  signers: Signer[];
  balances: Record<Asset, number>;
}

export interface BatchTxCache {
  unsignedTx: string;
  assembledTx: string;
  txHash: string;
  approvingSigners: string[];
}

export interface ChainEvent {
  txHash: string;
  blockHeight?: number;
  blockTime?: number;
  seenAt: string;
  kind: "treasury_tx";
}

export interface PersistedState {
  treasuryName: string;
  threshold: number;
  signers: Signer[];
  fallbackBalances: Record<Asset, number>;
  employees: Employee[];
  batches: PayrollBatch[];
  txCache: Record<string, BatchTxCache>;
  events?: ChainEvent[];
}

export interface Env {
  PAYCHAIN_KV?: KVNamespace;
  CARDANO_NETWORK?: string;
  DEMETER_API_KEY?: string;
  BLOCKFROST_PROJECT_ID?: string;
  INDEXER_URL?: string;
  YACI_ADMIN_URL?: string;
  FEE_PAYER_ADDRESS?: string;
  TREASURY_NAME?: string;
  TREASURY_THRESHOLD?: string;
  TREASURY_SIGNERS?: string;
  USDM_UNIT?: string;
  USDM_DECIMALS?: string;
  /** Optional injected provider for deterministic Worker unit tests. */
  __TEST_PROVIDER?: PayChainProvider;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const STATE_KEY = "paychain:state:v1";
const LOVELACE_PER_ADA = 1_000_000;
const DEFAULT_USDM_UNIT =
  "c0c6da9a1f5cf142eadc3dddba7d8ef8e40ff10756d77379c863a7d15553444d";

// Valid 28-byte (56-hex-char) default preprod payment key hashes & bech32 addresses
const DEFAULT_SIGNERS: Signer[] = [
  {
    name: "Ana López",
    role: "President",
    pkh: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c",
  },
  {
    name: "Carlos Ruiz",
    role: "Treasurer",
    pkh: "b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d",
  },
  {
    name: "Lucía Gómez",
    role: "Accountant",
    pkh: "c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e",
  },
];

// Real well-formed testnet enterprise bech32 addresses for default seeded employees
const DEFAULT_EMPLOYEES: Employee[] = [
  {
    id: "e1",
    name: "Martín Pérez",
    role: "Developer",
    address: "addr_test1qpyuezge9rdzymcsz6w9dhvmgnc9mqejcf5jhafhcp2zuq6rd890mceg0jdjlc5zvka6d8sg8h6088j7479xxgsfzxaqy9q0kd",
    salary: 1200,
    asset: "USDM",
  },
  {
    id: "e2",
    name: "Sofía Díaz",
    role: "Designer",
    address: "addr_test1qpz8a0f3emvs248g3t3yavm7y3a29d0kaax8pz3jsw26jr2escuagc7n5hc2u0lnxeshynul3zjkgkujw9ljgrmp69dqmen3k9",
    salary: 1000,
    asset: "USDM",
  },
  {
    id: "e3",
    name: "Juan Torres",
    role: "Operations",
    address: "addr_test1qzehhsnke44ucp737vmqfam72artp6m79u9vt0queymx95jnsdweq69r2mn868rpy3qn6267fm0f334n7ulyehh8xslske7q9y",
    salary: 2500,
    asset: "ADA",
  },
  {
    id: "e4",
    name: "Valentina Ríos",
    role: "Sales",
    address: "addr_test1qqs0h55haxr42zj9uqw07e09taqmfausfzlgh0f83cqr5y6u2pzflyc56av97p4r2jqddq3z8wehjfskt9lg7pzclu5sh2nqfw",
    salary: 900,
    asset: "USDM",
  },
];

let memoryState: PersistedState | null = null;

export function resetMemoryStateForTests(): void {
  memoryState = null;
}

function parseConfiguredSigners(raw?: string): Signer[] | null {
  if (!raw || !raw.trim()) return null;
  const entries = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (entries.length === 0) return null;
  return entries.map((entry, idx) => {
    const parts = entry.split(":").map((p) => p.trim());
    if (parts.length === 3) {
      return { name: parts[0]!, role: parts[1]!, pkh: parts[2]!.toLowerCase() };
    }
    return {
      name: `Signer ${idx + 1}`,
      role: "Board Member",
      pkh: parts[parts.length - 1]!.toLowerCase(),
    };
  });
}

function initialSeedState(env: Env): PersistedState {
  const signers = parseConfiguredSigners(env.TREASURY_SIGNERS) ?? DEFAULT_SIGNERS;
  const threshold = Math.max(1, Number(env.TREASURY_THRESHOLD ?? "2") || 2);
  return {
    treasuryName: env.TREASURY_NAME?.trim() || "Cooperativa La Bebida",
    threshold: Math.min(threshold, signers.length),
    signers,
    fallbackBalances: { ADA: 0, USDM: 0 },
    employees: structuredClone(DEFAULT_EMPLOYEES),
    batches: [],
    txCache: {},
  };
}

async function loadState(env: Env): Promise<PersistedState> {
  if (env.PAYCHAIN_KV) {
    const raw = await env.PAYCHAIN_KV.get(STATE_KEY);
    if (raw) return JSON.parse(raw) as PersistedState;
    const seeded = initialSeedState(env);
    await env.PAYCHAIN_KV.put(STATE_KEY, JSON.stringify(seeded));
    return seeded;
  }
  if (!memoryState) {
    memoryState = initialSeedState(env);
  }
  return memoryState;
}

async function saveState(env: Env, state: PersistedState): Promise<void> {
  if (env.PAYCHAIN_KV) {
    await env.PAYCHAIN_KV.put(STATE_KEY, JSON.stringify(state));
  } else {
    memoryState = state;
  }
}

function getNetworkName(env: Env): "preview" | "preprod" | "mainnet" {
  const raw = (env.CARDANO_NETWORK ?? "preprod").trim().toLowerCase();
  if (raw === "preview" || raw === "mainnet") return raw;
  return "preprod";
}

function resolveProvider(env: Env): PayChainProvider | undefined {
  if (env.__TEST_PROVIDER) return env.__TEST_PROVIDER;

  const indexerUrl = (env.INDEXER_URL ?? "").trim();
  if (indexerUrl) {
    const adminUrl = (env.YACI_ADMIN_URL ?? "").trim();
    return adminUrl
      ? new YaciProvider(indexerUrl, adminUrl)
      : new YaciProvider(indexerUrl);
  }

  const bfKey = (env.BLOCKFROST_PROJECT_ID ?? "").trim();
  if (bfKey) {
    return new BlockfrostProvider(bfKey);
  }

  const demeterKey = (env.DEMETER_API_KEY ?? "").trim();
  if (demeterKey) {
    const net = getNetworkName(env);
    return new BlockfrostProvider(
      `https://${demeterKey}.cardano-${net}.blockfrost-m1.demeter.run/api/v0`,
    );
  }

  return undefined;
}

async function resolveBuilderNetwork(
  env: Env,
  provider?: PayChainProvider,
): Promise<NetworkInput> {
  const net = getNetworkName(env);
  if (!(provider instanceof YaciProvider)) return net;

  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await provider.get("genesis");
    if (Number(genesis?.slot_length) > 0)
      slotLengthMs = Number(genesis.slot_length) * 1000;
    if (Number(genesis?.epoch_length) > 0)
      epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic))
      magic = genesis.network_magic;
  } catch {
    // default 1s devnet slots
  }
  const block = await provider.get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  return customNetwork({
    name: "devnet",
    magic,
    systemStart: time * 1000 - slot * slotLengthMs,
    slotLengthMs,
    epochLength,
  });
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

function getUsdmConfig(env: Env): { unit: string; scale: number } {
  const unit = (env.USDM_UNIT ?? DEFAULT_USDM_UNIT).trim().toLowerCase();
  const decimals = Math.max(0, Number(env.USDM_DECIMALS ?? "6") || 6);
  return { unit, scale: 10 ** decimals };
}

function toBaseUnits(amount: number, scale: number): bigint {
  return BigInt(Math.round(amount * scale));
}

async function buildTreasuryDto(
  env: Env,
  state: PersistedState,
): Promise<Treasury> {
  const provider = resolveProvider(env);
  const network = await resolveBuilderNetwork(env, provider);
  const contract = new PayChainContract({ provider, network });

  const treasuryConfig = {
    signers: state.signers.map((s) => s.pkh),
    threshold: state.threshold,
  };
  const scripts = contract.getTreasuryScripts(treasuryConfig);

  let balances: Record<Asset, number> = { ...state.fallbackBalances };
  if (provider) {
    try {
      const onChain = await contract.getTreasuryState(treasuryConfig);
      const { unit, scale } = getUsdmConfig(env);
      balances = {
        ADA: Number(onChain.lovelace) / LOVELACE_PER_ADA,
        USDM: Number(onChain.tokens[unit] ?? 0n) / scale,
      };
    } catch {
      // Address may have no UTxOs indexed yet (404 on some Blockfrost providers) -> 0 balance
      balances = { ADA: 0, USDM: 0 };
    }
  }

  return {
    name: state.treasuryName,
    scriptAddress: scripts.scriptAddress,
    threshold: state.threshold,
    signers: state.signers,
    balances,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      const state = await loadState(env);

      // GET /health
      if (request.method === "GET" && (path === "/" || path === "/health")) {
        const provider = resolveProvider(env);
        const contract = new PayChainContract({ network: getNetworkName(env) });
        const treasury = contract.getTreasuryScripts({
          signers: state.signers.map((s) => s.pkh),
          threshold: state.threshold,
        });
        const vesting = contract.getVestingScripts();
        return jsonResponse({
          ok: true,
          service: "paychain-worker",
          network: getNetworkName(env),
          hasChainProvider: Boolean(provider),
          treasuryAddress: treasury.scriptAddress,
          treasuryScriptHash: treasury.scriptHash,
          vestingAddress: vesting.scriptAddress,
          vestingScriptHash: vesting.scriptHash,
        });
      }

      // GET /events — on-chain treasury events synced by the Cron Trigger
      if (request.method === "GET" && path === "/events") {
        return jsonResponse(state.events ?? []);
      }

      // GET /treasury
      if (request.method === "GET" && path === "/treasury") {
        const dto = await buildTreasuryDto(env, state);
        return jsonResponse(dto);
      }

      // PUT /treasury/signers — configure real board wallet PKHs & threshold
      if (request.method === "PUT" && path === "/treasury/signers") {
        const body = (await request.json()) as {
          name?: string;
          threshold?: number;
          signers: Signer[];
        };
        if (!Array.isArray(body.signers) || body.signers.length === 0) {
          return errorResponse("`signers` must be a non-empty array of { name, role, pkh }.");
        }
        // Validate 56-hex-char PKHs and uniqueness
        const normalizedPkhs = dedupSigners(body.signers.map((s) => s.pkh));
        if (normalizedPkhs.length !== body.signers.length) {
          return errorResponse("Duplicate signer PKHs are not allowed.");
        }
        const threshold = body.threshold ?? state.threshold;
        if (!Number.isInteger(threshold) || threshold < 1 || threshold > body.signers.length) {
          return errorResponse(
            `Invalid threshold ${threshold} for ${body.signers.length} unique signers.`,
          );
        }
        state.signers = body.signers.map((s) => ({
          name: s.name,
          role: s.role,
          pkh: s.pkh.trim().toLowerCase(),
        }));
        state.threshold = threshold;
        if (body.name?.trim()) state.treasuryName = body.name.trim();
        await saveState(env, state);
        return jsonResponse(await buildTreasuryDto(env, state));
      }

      // GET /employees
      if (request.method === "GET" && path === "/employees") {
        return jsonResponse(state.employees);
      }

      // POST /employees
      if (request.method === "POST" && path === "/employees") {
        const body = (await request.json()) as Partial<Employee>;
        if (!body.name?.trim() || !body.address?.trim()) {
          return errorResponse("Employee `name` and `address` are required.");
        }
        if (body.asset !== "ADA" && body.asset !== "USDM") {
          return errorResponse('Employee `asset` must be "ADA" or "USDM".');
        }
        const salary = Number(body.salary);
        if (!Number.isFinite(salary) || salary < 0) {
          return errorResponse("Employee `salary` must be a non-negative number.");
        }

        const emp: Employee = {
          id: body.id?.trim() || `e${Date.now()}`,
          name: body.name.trim(),
          role: body.role?.trim() || "Member",
          address: body.address.trim(),
          salary,
          asset: body.asset,
        };

        const existingIdx = state.employees.findIndex((e) => e.id === emp.id);
        if (existingIdx >= 0) {
          state.employees[existingIdx] = emp;
        } else {
          state.employees.push(emp);
        }
        await saveState(env, state);
        return jsonResponse(emp, 201);
      }

      // GET /batches
      if (request.method === "GET" && path === "/batches") {
        return jsonResponse(state.batches);
      }

      // POST /batches
      if (request.method === "POST" && path === "/batches") {
        const body = (await request.json()) as {
          period?: string;
          createdAt?: string;
          lines?: PayrollLine[];
        };
        if (!body.period?.trim() || !Array.isArray(body.lines) || body.lines.length === 0) {
          return errorResponse("Batch `period` and a non-empty `lines` array are required.");
        }
        for (const line of body.lines) {
          if (!Number.isFinite(line.amount) || line.amount < 0) {
            return errorResponse("Every payroll line `amount` must be non-negative.");
          }
          if (line.bonus && (!Number.isFinite(line.bonus.amount) || line.bonus.amount <= 0)) {
            return errorResponse("Vested bonus `amount` must be positive.");
          }
        }

        const batch: PayrollBatch = {
          id: `b-${body.period.trim()}-${Date.now()}`,
          period: body.period.trim(),
          createdAt: body.createdAt ?? new Date().toISOString(),
          status: "pending",
          lines: body.lines,
          approvals: [],
        };
        state.batches.unshift(batch);
        await saveState(env, state);
        return jsonResponse(batch, 201);
      }

      // POST /batches/:batchId/payout-tx
      const payoutMatch = /^\/batches\/([^/]+)\/payout-tx$/.exec(path);
      if (request.method === "POST" && payoutMatch) {
        const batchId = decodeURIComponent(payoutMatch[1]!);
        const batch = state.batches.find((b) => b.id === batchId);
        if (!batch) return errorResponse(`Batch ${batchId} not found.`, 404);
        if (batch.status === "executed") {
          return errorResponse(`Batch ${batchId} has already been executed.`, 409);
        }

        let reqOpts: {
          signers?: string[];
          signerPkh?: string;
          payerAddress?: string;
          rebuild?: boolean;
        } = {};
        const rawText = await request.text();
        if (rawText.trim()) {
          reqOpts = JSON.parse(rawText) as typeof reqOpts;
        }

        // Freeze unsignedTx once at least one valid signature exists. When 0
        // approvals exist, preserve idempotency for bare retries while allowing
        // explicit caller `payerAddress`/`signerPkh` overrides so a failed
        // unauthorized attempt never poisons the batch cache.
        const existingCache = state.txCache[batchId];
        const hasCallerOverrides = Boolean(
          reqOpts.rebuild || reqOpts.signers || reqOpts.payerAddress || reqOpts.signerPkh,
        );
        if (existingCache && (batch.approvals.length > 0 ? !reqOpts.rebuild && !reqOpts.signers : !hasCallerOverrides)) {
          return jsonResponse({ unsignedTx: existingCache.unsignedTx });
        }

        const provider = resolveProvider(env);
        if (!provider) {
          return errorResponse(
            "Chain provider is not configured. Set DEMETER_API_KEY, BLOCKFROST_PROJECT_ID, or INDEXER_URL in Worker env.",
            503,
          );
        }

        const payerAddress =
          reqOpts.payerAddress?.trim() || (env.FEE_PAYER_ADDRESS ?? "").trim();
        if (!payerAddress) {
          return errorResponse(
            "A collateral/fee payer address is required (`payerAddress` in body or `FEE_PAYER_ADDRESS` in Worker env).",
            400,
          );
        }

        const treasurySigners = state.signers.map((s) => s.pkh);
        const requestedPkh = reqOpts.signerPkh?.trim().toLowerCase();
        const selectedApprovers = reqOpts.signers
          ? dedupSigners(reqOpts.signers)
          : (() => {
              const merged = [...batch.approvals];
              if (
                requestedPkh &&
                treasurySigners.includes(requestedPkh) &&
                !merged.includes(requestedPkh)
              ) {
                merged.push(requestedPkh);
              }
              for (const s of treasurySigners) {
                if (merged.length >= state.threshold) break;
                if (!merged.includes(s)) merged.push(s);
              }
              return merged;
            })();

        const { unit: usdmUnit, scale: usdmScale } = getUsdmConfig(env);
        const nowMs = Date.now();

        const payments: PayoutRecipient[] = batch.lines.map((line) => {
          const emp = state.employees.find((e) => e.id === line.employeeId);
          if (!emp) {
            throw new Error(`Employee ${line.employeeId} referenced in batch ${batchId} not found.`);
          }
          const recipient: PayoutRecipient = { address: emp.address };
          if (line.amount > 0) {
            if (line.asset === "ADA") {
              recipient.lovelace = toBaseUnits(line.amount, LOVELACE_PER_ADA);
            } else {
              recipient.tokens = {
                [usdmUnit]: toBaseUnits(line.amount, usdmScale),
              };
            }
          }
          if (line.bonus && line.bonus.amount > 0) {
            const parsedUnlock = Date.parse(line.bonus.unlocksAt);
            const unlocksAtMs = Number.isFinite(parsedUnlock)
              ? Math.max(parsedUnlock, nowMs + 60_000)
              : nowMs + 30 * 86_400_000;
            recipient.bonus = {
              ...(line.asset === "ADA"
                ? { lovelace: toBaseUnits(line.bonus.amount, LOVELACE_PER_ADA) }
                : { tokens: { [usdmUnit]: toBaseUnits(line.bonus.amount, usdmScale) } }),
              startTimeMs: nowMs,
              unlocksAtMs,
            };
          }
          return recipient;
        });

        const network = await resolveBuilderNetwork(env, provider);
        const contract = new PayChainContract({ provider, network });
        const { built, approvingSigners } = await contract.buildPayoutTx(
          { signers: treasurySigners, threshold: state.threshold },
          { batchId: batch.id, payments },
          {
            approvingSigners: selectedApprovers,
            payer: payerAddress,
            // 6-hour validity window so asynchronous co-signers can collect witnesses safely
            validUntilMs: nowMs + 6 * 60 * 60 * 1000,
          },
        );

        state.txCache[batchId] = {
          unsignedTx: built.tx,
          assembledTx: built.tx,
          txHash: built.txHash,
          approvingSigners,
        };
        await saveState(env, state);

        return jsonResponse({ unsignedTx: built.tx });
      }

      // POST /batches/:batchId/witness
      const witnessMatch = /^\/batches\/([^/]+)\/witness$/.exec(path);
      if (request.method === "POST" && witnessMatch) {
        const batchId = decodeURIComponent(witnessMatch[1]!);
        const batch = state.batches.find((b) => b.id === batchId);
        if (!batch) return errorResponse(`Batch ${batchId} not found.`, 404);
        if (batch.status === "executed") {
          return errorResponse(`Batch ${batchId} has already been executed.`, 409);
        }

        const body = (await request.json()) as {
          signedTx?: string;
          pkh?: string;
        };
        const pkh = (body.pkh ?? "").trim().toLowerCase();
        const signedTx = (body.signedTx ?? "").trim();
        if (!pkh || !signedTx) {
          return errorResponse("Both `signedTx` and `pkh` are required.");
        }

        const isAuthorizedMember = state.signers.some(
          (s) => s.pkh.toLowerCase() === pkh,
        );
        if (!isAuthorizedMember) {
          return errorResponse(
            `Signer ${pkh} is not an authorized member of the multisig treasury.`,
            403,
          );
        }

        const cached = state.txCache[batchId];
        if (!cached) {
          return errorResponse(
            `No unsigned payout transaction built yet for batch ${batchId}. Call POST /batches/${batchId}/payout-tx first.`,
            409,
          );
        }

        if (!cached.approvingSigners.includes(pkh)) {
          const expectedNames = cached.approvingSigners
            .map((pk) => state.signers.find((s) => s.pkh === pk)?.name ?? pk.slice(0, 8))
            .join(" & ");
          return errorResponse(
            `This pending transaction requires signatures from ${expectedNames}. Reset signatures to select a different signer pair.`,
            409,
          );
        }

        const { mergedTxHex, verifiedSigners } = await mergePartialWitness(
          cached.assembledTx,
          signedTx,
        );

        if (!verifiedSigners.includes(pkh)) {
          return errorResponse(
            `Provided witness does not contain a valid Ed25519 signature from ${pkh} for transaction ${cached.txHash}.`,
            400,
          );
        }

        cached.assembledTx = mergedTxHex;
        if (!batch.approvals.includes(pkh)) {
          batch.approvals.push(pkh);
        }
        if (batch.approvals.length >= state.threshold) {
          batch.status = "approved";
        }

        await saveState(env, state);
        return jsonResponse(batch);
      }

      // POST /batches/:batchId/reset
      const resetMatch = /^\/batches\/([^/]+)\/reset$/.exec(path);
      if (request.method === "POST" && resetMatch) {
        const batchId = decodeURIComponent(resetMatch[1]!);
        const batch = state.batches.find((b) => b.id === batchId);
        if (!batch) return errorResponse(`Batch ${batchId} not found.`, 404);
        if (batch.status === "executed") {
          return errorResponse(`Batch ${batchId} has already been executed.`, 409);
        }
        batch.approvals = [];
        batch.status = "pending";
        delete state.txCache[batchId];
        await saveState(env, state);
        return jsonResponse(batch);
      }

      // POST /batches/:batchId/submit
      const submitMatch = /^\/batches\/([^/]+)\/submit$/.exec(path);
      if (request.method === "POST" && submitMatch) {
        const batchId = decodeURIComponent(submitMatch[1]!);
        const batch = state.batches.find((b) => b.id === batchId);
        if (!batch) return errorResponse(`Batch ${batchId} not found.`, 404);
        if (batch.status === "executed" && batch.txHash) {
          return jsonResponse({ txHash: batch.txHash });
        }
        if (batch.approvals.length < state.threshold) {
          return errorResponse(
            `Threshold not met: batch has ${batch.approvals.length}/${state.threshold} approvals.`,
            409,
          );
        }

        const cached = state.txCache[batchId];
        if (!cached) {
          return errorResponse(
            `Missing assembled transaction for batch ${batchId}.`,
            409,
          );
        }

        const provider = resolveProvider(env);
        if (!provider) {
          return errorResponse(
            "Chain provider is not configured. Set DEMETER_API_KEY, BLOCKFROST_PROJECT_ID, or INDEXER_URL.",
            503,
          );
        }

        const txHash = await provider.submitTx(cached.assembledTx);
        batch.status = "executed";
        batch.txHash = txHash;
        batch.executedAt = new Date().toISOString();

        // Update fallback ledger balances when operating against a mock/cached balance
        for (const line of batch.lines) {
          const totalOut = line.amount + (line.bonus?.amount ?? 0);
          state.fallbackBalances[line.asset] = Math.max(
            0,
            state.fallbackBalances[line.asset] - totalOut,
          );
        }

        await saveState(env, state);
        return jsonResponse({ txHash });
      }

      return errorResponse(`Route not found: ${request.method} ${path}`, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return errorResponse(message, 500);
    }
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    _ctx: ExecutionContext,
  ): Promise<void> {
    const provider = resolveProvider(env);
    if (!provider) return;

    const state = await loadState(env);
    const network = await resolveBuilderNetwork(env, provider);
    const contract = new PayChainContract({ provider, network });
    const treasury = contract.getTreasuryScripts({
      signers: state.signers.map((s) => s.pkh),
      threshold: state.threshold,
    });

    try {
      const txs = await provider.fetchAddressTxs(treasury.scriptAddress);
      const existing = state.events ?? [];
      const seen = new Set(existing.map((e) => e.txHash));
      const added: ChainEvent[] = [];

      for (const tx of txs) {
        if (!tx.hash || seen.has(tx.hash)) continue;
        seen.add(tx.hash);
        added.push({
          txHash: tx.hash,
          blockHeight: tx.blockHeight,
          blockTime: tx.blockTime,
          seenAt: new Date().toISOString(),
          kind: "treasury_tx",
        });
      }

      if (added.length > 0) {
        state.events = [...added, ...existing].slice(0, 50);
        await saveState(env, state);
      }
    } catch {
      // Address may have no transactions indexed yet; skip KV write to stay within free tier.
    }
  },
};
