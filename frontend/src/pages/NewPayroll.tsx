import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useStore } from "../lib/store";
import { fmt } from "../lib/config";
import type { PayrollLine } from "../lib/types";

const thisPeriod = () => new Date().toISOString().slice(0, 7);

export default function NewPayroll() {
  const { employees, treasury, createBatch } = useStore();
  const nav = useNavigate();
  const [period, setPeriod] = useState(thisPeriod());
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lines, setLines] = useState<Record<string, { include: boolean; amount: number; bonus: number; unlocksAt: string }>>(() =>
    Object.fromEntries(employees.map((e) => [e.id, { include: true, amount: e.salary, bonus: 0, unlocksAt: "" }])),
  );

  useEffect(() => {
    setLines((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const e of employees) {
        if (!next[e.id]) {
          next[e.id] = { include: true, amount: e.salary, bonus: 0, unlocksAt: "" };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [employees]);

  const getLine = (e: (typeof employees)[number]) =>
    lines[e.id] ?? { include: true, amount: e.salary, bonus: 0, unlocksAt: "" };

  const selected = employees.filter((e) => getLine(e).include);
  const totals = selected.reduce(
    (acc, e) => {
      const line = getLine(e);
      acc[e.asset] += line.amount + (line.bonus || 0);
      return acc;
    },
    { ADA: 0, USDM: 0 },
  );
  const insufficient = totals.ADA > treasury.balances.ADA || totals.USDM > treasury.balances.USDM;
  const bonusMissingDate = selected.some((e) => {
    const line = getLine(e);
    return line.bonus > 0 && !line.unlocksAt;
  });

  const submit = async () => {
    setFormError(null);
    setSubmitting(true);
    try {
      const payload: PayrollLine[] = selected.map((e) => {
        const line = getLine(e);
        return {
          employeeId: e.id,
          amount: line.amount,
          asset: e.asset,
          ...(line.bonus > 0 ? { bonus: { amount: line.bonus, unlocksAt: line.unlocksAt } } : {}),
        };
      });
      await createBatch(period, payload);
      nav("/approvals");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const set = (id: string, patch: Partial<(typeof lines)[string]>) =>
    setLines((l) => {
      const emp = employees.find((e) => e.id === id);
      const base = l[id] ?? { include: true, amount: emp?.salary ?? 0, bonus: 0, unlocksAt: "" };
      return { ...l, [id]: { ...base, ...patch } };
    });

  return (
    <div className="card space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">New payroll batch</h1>
          <p className="mt-1 text-sm text-slate-400">
            Select employees and optional ContractsLibrary linear bonuses. Requires {treasury.threshold} of {treasury.signers.length} signatures before funds leave the treasury.
          </p>
        </div>
        <label className="text-sm">
          Period
          <input type="month" className="input mt-1" value={period} onChange={(e) => setPeriod(e.target.value)} />
        </label>
      </div>

      {formError && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {formError}
        </div>
      )}

      <table className="w-full">
        <thead>
          <tr><th className="th"></th><th className="th">Employee</th><th className="th">Salary</th><th className="th">Vested bonus</th><th className="th">Bonus unlocks</th></tr>
        </thead>
        <tbody>
          {employees.map((e) => {
            const line = getLine(e);
            return (
              <tr key={e.id} className={line.include ? "" : "opacity-40"}>
                <td className="td"><input type="checkbox" checked={line.include} onChange={(ev) => set(e.id, { include: ev.target.checked })} /></td>
                <td className="td">{e.name}<span className="block text-xs text-slate-400">{e.role}</span></td>
                <td className="td">
                  <div className="flex items-center gap-2">
                    <input type="number" min="0" className="input w-28" value={line.amount} onChange={(ev) => set(e.id, { amount: Number(ev.target.value) })} />
                    <span className="text-xs text-slate-400">{e.asset}</span>
                  </div>
                </td>
                <td className="td"><input type="number" min="0" className="input w-24" value={line.bonus} onChange={(ev) => set(e.id, { bonus: Number(ev.target.value) })} /></td>
                <td className="td"><input type="date" className="input" disabled={!line.bonus} value={line.unlocksAt} onChange={(ev) => set(e.id, { unlocksAt: ev.target.value })} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-4">
        <div className="text-sm">
          <p>Total: <b>{fmt(totals.USDM, "USDM")}</b> + <b>{fmt(totals.ADA, "ADA")}</b></p>
          {insufficient && <p className="text-red-400">Treasury balance is not enough for this batch.</p>}
          {bonusMissingDate && <p className="text-amber-300">Set an unlock date for every vested bonus.</p>}
        </div>
        <button className="btn-primary" disabled={submitting || !selected.length || insufficient || bonusMissingDate} onClick={submit}>
          {submitting ? "Proposing batch…" : "Propose batch for approval"}
        </button>
      </div>
    </div>
  );
}
