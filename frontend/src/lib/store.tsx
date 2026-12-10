import { createContext, useContext, useState, type ReactNode } from "react";
import { mockBatches, mockEmployees, mockTreasury } from "./mockData";
import type { Employee, PayrollBatch, PayrollLine, Treasury } from "./types";

interface Store {
  treasury: Treasury;
  employees: Employee[];
  batches: PayrollBatch[];
  addEmployee: (e: Omit<Employee, "id">) => void;
  createBatch: (period: string, lines: PayrollLine[]) => PayrollBatch;
  approve: (batchId: string, signerPkh: string) => void;
  execute: (batchId: string) => void;
}

const Ctx = createContext<Store | null>(null);

const fakeHash = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

// Mock-mode store. For "live" mode, swap each action for the matching call in api.ts.
export function StoreProvider({ children }: { children: ReactNode }) {
  const [treasury, setTreasury] = useState(mockTreasury);
  const [employees, setEmployees] = useState(mockEmployees);
  const [batches, setBatches] = useState(mockBatches);

  const addEmployee: Store["addEmployee"] = (e) =>
    setEmployees((prev) => [...prev, { ...e, id: `e${Date.now()}` }]);

  const createBatch: Store["createBatch"] = (period, lines) => {
    const batch: PayrollBatch = {
      id: `b-${period}-${Date.now()}`,
      period,
      createdAt: new Date().toISOString(),
      status: "pending",
      lines,
      approvals: [],
    };
    setBatches((prev) => [batch, ...prev]);
    return batch;
  };

  const approve: Store["approve"] = (batchId, pkh) =>
    setBatches((prev) =>
      prev.map((b) => {
        if (b.id !== batchId || b.approvals.includes(pkh)) return b;
        const approvals = [...b.approvals, pkh];
        return {
          ...b,
          approvals,
          status: approvals.length >= treasury.threshold ? "approved" : "pending",
        };
      }),
    );

  const execute: Store["execute"] = (batchId) => {
    const batch = batches.find((b) => b.id === batchId);
    if (!batch || batch.status !== "approved") return;
    const totals = { ADA: 0, USDM: 0 };
    batch.lines.forEach((l) => (totals[l.asset] += l.amount));
    setTreasury((t) => ({
      ...t,
      balances: { ADA: t.balances.ADA - totals.ADA, USDM: t.balances.USDM - totals.USDM },
    }));
    setBatches((prev) =>
      prev.map((b) =>
        b.id === batchId
          ? { ...b, status: "executed", txHash: fakeHash(), executedAt: new Date().toISOString() }
          : b,
      ),
    );
  };

  return (
    <Ctx.Provider value={{ treasury, employees, batches, addEmployee, createBatch, approve, execute }}>
      {children}
    </Ctx.Provider>
  );
}

export const useStore = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside StoreProvider");
  return s;
};

export const batchTotals = (b: PayrollBatch) =>
  b.lines.reduce(
    (acc, l) => {
      acc[l.asset] += l.amount;
      if (l.bonus) acc[l.asset] += l.bonus.amount;
      return acc;
    },
    { ADA: 0, USDM: 0 },
  );
