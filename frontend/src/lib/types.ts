export type Asset = "ADA" | "USDM";

export interface Signer {
  name: string;
  role: string;
  pkh: string; // payment key hash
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
  bonus?: { amount: number; unlocksAt: string }; // vested bonus (ISO date)
}

export interface PayrollBatch {
  id: string;
  period: string; // e.g. "2026-12"
  createdAt: string;
  status: BatchStatus;
  lines: PayrollLine[];
  approvals: string[]; // signer pkhs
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
