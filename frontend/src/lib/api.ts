import { config } from "./config";
import type { Employee, PayrollBatch, Treasury } from "./types";

/**
 * Integration points with the backend (Cloudflare Worker) and off-chain code.
 * In "mock" mode the store never calls these. In "live" mode each function
 * talks to the Worker, which builds unsigned txs with the off-chain library.
 * The frontend only signs (wallet.signTx) and submits.
 *
 * Endpoint names are a proposal — align them with the Worker.
 */

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${config.apiUrl}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const raw = await res.text();
    let msg = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      if (parsed?.error) msg = parsed.error;
    } catch {
      // keep raw text
    }
    throw new Error(msg || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getTreasury: () => http<Treasury>("/treasury"),
  getEmployees: () => http<Employee[]>("/employees"),
  getBatches: () => http<PayrollBatch[]>("/batches"),

  saveEmployee: (e: Employee) =>
    http<Employee>("/employees", { method: "POST", body: JSON.stringify(e) }),

  createBatch: (b: Omit<PayrollBatch, "id" | "status" | "approvals">) =>
    http<PayrollBatch>("/batches", { method: "POST", body: JSON.stringify(b) }),

  /** Returns the unsigned tx (CBOR hex) that pays the batch from the treasury script. */
  buildPayoutTx: (batchId: string, opts?: { payerAddress?: string; signerPkh?: string }) =>
    http<{ unsignedTx: string }>(`/batches/${batchId}/payout-tx`, {
      method: "POST",
      body: opts ? JSON.stringify(opts) : undefined,
    }),

  /** Clears collected partial signatures on an unexecuted batch so a new signer pair can sign. */
  resetApprovals: (batchId: string) =>
    http<PayrollBatch>(`/batches/${batchId}/reset`, { method: "POST" }),

  /** Stores one signer's partial witness until the threshold is reached. */
  addWitness: (batchId: string, signedTx: string, pkh: string) =>
    http<PayrollBatch>(`/batches/${batchId}/witness`, {
      method: "POST",
      body: JSON.stringify({ signedTx, pkh }),
    }),

  /** Assembles all witnesses and submits; returns the tx hash. */
  submit: (batchId: string) =>
    http<{ txHash: string }>(`/batches/${batchId}/submit`, { method: "POST" }),
};
