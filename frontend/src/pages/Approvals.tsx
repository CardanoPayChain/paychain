import { batchTotals, useStore } from "../lib/store";
import { config, fmt } from "../lib/config";
import StatusBadge from "../components/StatusBadge";

/**
 * Demo: in mock mode you pick which signer you are.
 * Live: the connected wallet's key hash identifies the signer, the Worker returns
 * the unsigned payout tx, each signer calls wallet.signTx(tx, true) (partial sign)
 * and the Worker submits once the threshold is met.
 */
export default function Approvals() {
  const { batches, treasury, employees, approve, execute } = useStore();
  const open = batches.filter((b) => b.status !== "executed");

  if (!open.length) return <div className="card text-slate-400">No batches waiting for approval.</div>;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Approvals</h1>
      {open.map((b) => {
        const t = batchTotals(b);
        return (
          <div key={b.id} className="card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold">Payroll {b.period} <StatusBadge status={b.status} /></p>
                <p className="text-sm text-slate-400">
                  {b.lines.length} payments · {fmt(t.USDM, "USDM")} + {fmt(t.ADA, "ADA")}
                </p>
              </div>
              <p className="text-sm">{b.approvals.length} / {treasury.threshold} signatures</p>
            </div>

            <div className="h-2 overflow-hidden rounded-full bg-line">
              <div className="h-full bg-brand transition-all" style={{ width: `${Math.min(100, (b.approvals.length / treasury.threshold) * 100)}%` }} />
            </div>

            <details className="text-sm">
              <summary className="cursor-pointer text-slate-400">See payments</summary>
              <ul className="mt-2 space-y-1">
                {b.lines.map((l) => (
                  <li key={l.employeeId}>
                    {employees.find((e) => e.id === l.employeeId)?.name}: {fmt(l.amount, l.asset)}
                    {l.bonus && ` + ${fmt(l.bonus.amount, l.asset)} vested until ${l.bonus.unlocksAt}`}
                  </li>
                ))}
              </ul>
            </details>

            <div className="flex flex-wrap gap-2">
              {treasury.signers.map((s) => {
                const signed = b.approvals.includes(s.pkh);
                return (
                  <button key={s.pkh} className={signed ? "btn-ghost" : "btn-ghost"} disabled={signed} onClick={() => approve(b.id, s.pkh)}>
                    {signed ? "✓ " : ""}Sign as {s.name}
                    {config.dataMode === "mock" && !signed && <span className="text-xs text-slate-500">(demo)</span>}
                  </button>
                );
              })}
              <button className="btn-primary ml-auto" disabled={b.status !== "approved"} onClick={() => execute(b.id)}>
                Execute payout
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
