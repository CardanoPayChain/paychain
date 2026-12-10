import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useStore } from "../lib/store";
import { fmt } from "../lib/config";
import type { PayrollLine } from "../lib/types";

const thisPeriod = () => new Date().toISOString().slice(0, 7);

export default function NewPayroll() {
  const { employees, treasury, createBatch } = useStore();
  const nav = useNavigate();
  const [period, setPeriod] = useState(thisPeriod());
  const [lines, setLines] = useState<Record<string, { include: boolean; amount: number; bonus: number; unlocksAt: string }>>(
    Object.fromEntries(employees.map((e) => [e.id, { include: true, amount: e.salary, bonus: 0, unlocksAt: "" }])),
  );

  const selected = employees.filter((e) => lines[e.id]?.include);
  const totals = selected.reduce(
    (acc, e) => {
      acc[e.asset] += lines[e.id].amount + (lines[e.id].bonus || 0);
      return acc;
    },
    { ADA: 0, USDM: 0 },
  );
  const insufficient = totals.ADA > treasury.balances.ADA || totals.USDM > treasury.balances.USDM;
  const bonusMissingDate = selected.some((e) => lines[e.id].bonus > 0 && !lines[e.id].unlocksAt);

  const submit = () => {
    const payload: PayrollLine[] = selected.map((e) => ({
      employeeId: e.id,
      amount: lines[e.id].amount,
      asset: e.asset,
      ...(lines[e.id].bonus > 0 ? { bonus: { amount: lines[e.id].bonus, unlocksAt: lines[e.id].unlocksAt } } : {}),
    }));
    createBatch(period, payload);
    nav("/approvals");
  };

  const set = (id: string, patch: Partial<(typeof lines)[string]>) => setLines((l) => ({ ...l, [id]: { ...l[id], ...patch } }));

  return (
    <div className="card space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">New payroll batch</h1>
          <p className="text-sm text-slate-400">Needs {treasury.threshold} of {treasury.signers.length} signatures before funds leave the treasury.</p>
        </div>
        <label className="text-sm">
          Period
          <input type="month" className="input mt-1" value={period} onChange={(e) => setPeriod(e.target.value)} />
        </label>
      </div>

      <table className="w-full">
        <thead>
          <tr><th className="th"></th><th className="th">Employee</th><th className="th">Salary</th><th className="th">Vested bonus</th><th className="th">Bonus unlocks</th></tr>
        </thead>
        <tbody>
          {employees.map((e) => (
            <tr key={e.id} className={lines[e.id].include ? "" : "opacity-40"}>
              <td className="td"><input type="checkbox" checked={lines[e.id].include} onChange={(ev) => set(e.id, { include: ev.target.checked })} /></td>
              <td className="td">{e.name}<span className="block text-xs text-slate-400">{e.role}</span></td>
              <td className="td">
                <div className="flex items-center gap-2">
                  <input type="number" min="0" className="input w-28" value={lines[e.id].amount} onChange={(ev) => set(e.id, { amount: Number(ev.target.value) })} />
                  <span className="text-xs text-slate-400">{e.asset}</span>
                </div>
              </td>
              <td className="td"><input type="number" min="0" className="input w-24" value={lines[e.id].bonus} onChange={(ev) => set(e.id, { bonus: Number(ev.target.value) })} /></td>
              <td className="td"><input type="date" className="input" disabled={!lines[e.id].bonus} value={lines[e.id].unlocksAt} onChange={(ev) => set(e.id, { unlocksAt: ev.target.value })} /></td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-4">
        <div className="text-sm">
          <p>Total: <b>{fmt(totals.USDM, "USDM")}</b> + <b>{fmt(totals.ADA, "ADA")}</b></p>
          {insufficient && <p className="text-red-400">Treasury balance is not enough for this batch.</p>}
          {bonusMissingDate && <p className="text-amber-300">Set an unlock date for every vested bonus.</p>}
        </div>
        <button className="btn-primary" disabled={!selected.length || insufficient || bonusMissingDate} onClick={submit}>
          Propose batch for approval
        </button>
      </div>
    </div>
  );
}
