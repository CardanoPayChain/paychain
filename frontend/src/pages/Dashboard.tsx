import { Link } from "react-router-dom";
import { batchTotals, useStore } from "../lib/store";
import { config, fmt, shortAddr } from "../lib/config";
import StatusBadge from "../components/StatusBadge";

export default function Dashboard() {
  const { treasury, batches, employees } = useStore();
  const pending = batches.filter((b) => b.status !== "executed");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{treasury.name}</h1>
        <p className="text-sm text-slate-400">
          Multisig treasury · {treasury.threshold} of {treasury.signers.length} signatures ·{" "}
          <a
            href={`https://preprod.cardanoscan.io/address/${treasury.scriptAddress}`}
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-white"
          >
            {shortAddr(treasury.scriptAddress)}
          </a>
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        {(Object.keys(treasury.balances) as (keyof typeof treasury.balances)[]).map((a) => (
          <div key={a} className="card">
            <p className="text-xs text-slate-400">Balance</p>
            <p className="mt-1 text-2xl font-semibold">{fmt(treasury.balances[a], a)}</p>
          </div>
        ))}
        <div className="card">
          <p className="text-xs text-slate-400">Employees</p>
          <p className="mt-1 text-2xl font-semibold">{employees.length}</p>
        </div>
        <div className="card">
          <p className="text-xs text-slate-400">Awaiting signatures</p>
          <p className="mt-1 text-2xl font-semibold">{pending.length}</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card md:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Payroll batches</h2>
            <Link to="/payroll/new" className="btn-primary">New payroll</Link>
          </div>
          <table className="w-full">
            <thead>
              <tr><th className="th">Period</th><th className="th">Total</th><th className="th">Approvals</th><th className="th">Status</th></tr>
            </thead>
            <tbody>
              {batches.map((b) => {
                const t = batchTotals(b);
                return (
                  <tr key={b.id}>
                    <td className="td">{b.period}</td>
                    <td className="td">{[t.USDM && fmt(t.USDM, "USDM"), t.ADA && fmt(t.ADA, "ADA")].filter(Boolean).join(" + ")}</td>
                    <td className="td">{b.approvals.length}/{treasury.threshold}</td>
                    <td className="td">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={b.status} />
                        {b.txHash && (
                          <a
                            href={`${config.explorerUrl}${b.txHash}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-brand/40 bg-brand/10 px-2 py-0.5 text-xs font-medium text-brand hover:bg-brand/20"
                          >
                            View tx ↗
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2 className="mb-3 font-semibold">Signers</h2>
          <ul className="space-y-3">
            {treasury.signers.map((s) => (
              <li key={s.pkh} className="flex items-center justify-between">
                <div>
                  <p className="text-sm">{s.name}</p>
                  <p className="text-xs text-slate-400">{s.role}</p>
                </div>
                <code className="text-xs text-slate-500">{shortAddr(s.pkh, 6)}</code>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
