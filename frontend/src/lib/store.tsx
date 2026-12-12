import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useWallet } from "@meshsdk/react";
import { api } from "./api";
import { config } from "./config";
import { mockBatches, mockEmployees, mockTreasury } from "./mockData";
import type { Employee, PayrollBatch, PayrollLine, Treasury } from "./types";

interface Store {
  treasury: Treasury;
  employees: Employee[];
  batches: PayrollBatch[];
  loading: boolean;
  error: string | null;
  addEmployee: (e: Omit<Employee, "id">) => Promise<void> | void;
  createBatch: (period: string, lines: PayrollLine[]) => Promise<PayrollBatch> | PayrollBatch;
  approve: (batchId: string, signerPkh: string) => Promise<void> | void;
  resetApprovals: (batchId: string) => Promise<void> | void;
  execute: (batchId: string) => Promise<string | undefined> | void;
}

const emptyTreasury: Treasury = {
  name: "PayChain Treasury",
  scriptAddress: "",
  threshold: 2,
  signers: [],
  balances: { ADA: 0, USDM: 0 },
};

const Ctx = createContext<Store | null>(null);

const fakeHash = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

export function StoreProvider({ children }: { children: ReactNode }) {
  const { wallet, connected } = useWallet();
  const isLive = config.dataMode === "live";

  const [treasury, setTreasury] = useState<Treasury>(isLive ? emptyTreasury : mockTreasury);
  const [employees, setEmployees] = useState<Employee[]>(isLive ? [] : mockEmployees);
  const [batches, setBatches] = useState<PayrollBatch[]>(isLive ? [] : mockBatches);
  const [loading, setLoading] = useState<boolean>(isLive);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isLive) return;
    let cancelled = false;
    const refresh = (initial = false) => {
      if (initial) setLoading(true);
      Promise.all([api.getTreasury(), api.getEmployees(), api.getBatches()])
        .then(([t, e, b]) => {
          if (cancelled) return;
          setTreasury(t);
          setEmployees(e);
          setBatches(b);
          setError(null);
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (!cancelled && initial) setLoading(false);
        });
    };
    refresh(true);
    const id = setInterval(() => refresh(false), 15_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [isLive]);

  const addEmployee: Store["addEmployee"] = async (e) => {
    if (!isLive) {
      setEmployees((prev) => [...prev, { ...e, id: `e${Date.now()}` }]);
      return;
    }
    const saved = await api.saveEmployee({ ...e, id: `e${Date.now()}` });
    setEmployees((prev) => [...prev, saved]);
  };

  const createBatch: Store["createBatch"] = async (period, lines) => {
    if (!isLive) {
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
    }
    const created = await api.createBatch({
      period,
      createdAt: new Date().toISOString(),
      lines,
    });
    setBatches((prev) => [created, ...prev]);
    return created;
  };

  const approve: Store["approve"] = async (batchId, pkh) => {
    if (!isLive) {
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
      return;
    }
    if (!connected || !wallet) {
      throw new Error("Connect your Cardano Preprod wallet before signing.");
    }
    const payerAddress = await wallet.getChangeAddress();
    const { unsignedTx } = await api.buildPayoutTx(batchId, { payerAddress, signerPkh: pkh });
    const signedTx = await wallet.signTx(unsignedTx, true);
    const updated = await api.addWitness(batchId, signedTx, pkh);
    setBatches((prev) => prev.map((b) => (b.id === batchId ? updated : b)));
  };

  const resetApprovals: Store["resetApprovals"] = async (batchId) => {
    if (!isLive) {
      setBatches((prev) =>
        prev.map((b) => (b.id === batchId ? { ...b, approvals: [], status: "pending" } : b)),
      );
      return;
    }
    const updated = await api.resetApprovals(batchId);
    setBatches((prev) => prev.map((b) => (b.id === batchId ? updated : b)));
  };

  const execute: Store["execute"] = async (batchId) => {
    if (!isLive) {
      const batch = batches.find((b) => b.id === batchId);
      if (!batch || batch.status !== "approved") return;
      const totals = { ADA: 0, USDM: 0 };
      batch.lines.forEach((l) => (totals[l.asset] += l.amount));
      setTreasury((t) => ({
        ...t,
        balances: { ADA: t.balances.ADA - totals.ADA, USDM: t.balances.USDM - totals.USDM },
      }));
      const hash = fakeHash();
      setBatches((prev) =>
        prev.map((b) =>
          b.id === batchId
            ? { ...b, status: "executed", txHash: hash, executedAt: new Date().toISOString() }
            : b,
        ),
      );
      return hash;
    }
    const { txHash } = await api.submit(batchId);
    setBatches((prev) =>
      prev.map((b) =>
        b.id === batchId
          ? { ...b, status: "executed", txHash, executedAt: new Date().toISOString() }
          : b,
      ),
    );
    const refreshed = await api.getTreasury();
    setTreasury(refreshed);
    return txHash;
  };

  return (
    <Ctx.Provider
      value={{
        treasury,
        employees,
        batches,
        loading,
        error,
        addEmployee,
        createBatch,
        approve,
        resetApprovals,
        execute,
      }}
    >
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
