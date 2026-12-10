import type { Employee, PayrollBatch, Treasury } from "./types";

// Demo data so the UI works before the validators and the Worker are ready.
export const mockTreasury: Treasury = {
  name: "Cooperativa La Bebida",
  scriptAddress: "addr_test1wz_PENDING_SCRIPT_ADDRESS_FROM_DEPLOY",
  threshold: 2,
  signers: [
    { name: "Ana López", role: "President", pkh: "pkh_ana" },
    { name: "Carlos Ruiz", role: "Treasurer", pkh: "pkh_carlos" },
    { name: "Lucía Gómez", role: "Accountant", pkh: "pkh_lucia" },
  ],
  balances: { ADA: 25000, USDM: 18000 },
};

export const mockEmployees: Employee[] = [
  { id: "e1", name: "Martín Pérez", role: "Developer", address: "addr_test1qpm4rtin00000000000000000000000000001", salary: 1200, asset: "USDM" },
  { id: "e2", name: "Sofía Díaz", role: "Designer", address: "addr_test1qsof1a00000000000000000000000000000002", salary: 1000, asset: "USDM" },
  { id: "e3", name: "Juan Torres", role: "Operations", address: "addr_test1qjuan000000000000000000000000000000003", salary: 2500, asset: "ADA" },
  { id: "e4", name: "Valentina Ríos", role: "Sales", address: "addr_test1qva1en00000000000000000000000000000004", salary: 900, asset: "USDM" },
];

export const mockBatches: PayrollBatch[] = [
  {
    id: "b-2026-11",
    period: "2026-11",
    createdAt: "2026-11-28T12:00:00Z",
    status: "executed",
    lines: mockEmployees.map((e) => ({ employeeId: e.id, amount: e.salary, asset: e.asset })),
    approvals: ["pkh_ana", "pkh_carlos"],
    txHash: "demo0f3a9c1e7b2d4a5f6e8c9b0a1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c",
    executedAt: "2026-11-30T15:00:00Z",
  },
];
