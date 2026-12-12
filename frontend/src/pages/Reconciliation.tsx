import { useStore } from "../lib/store";
import { config, fmt, shortAddr } from "../lib/config";
import { exportCsv, exportPayslip } from "../lib/export";

export default function Reconciliation() {
  const { batches, employees, treasury } = useStore();
  const executed = batches.filter((b) => b.status === "executed");

  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Reconciliation &amp; Receipts</h1>
          <p className="mt-1 text-sm text-slate-400">
            Auditable ledger matching every payroll disbursement to its Cardano Preprod transaction hash. Export CSV for accounting or individual PDF payslips.
          </p>
        </div>
        <button className="btn-primary" disabled={!executed.length} onClick={() => exportCsv(executed, employees)}>
          Export CSV
        </button>
      </div>

      <table className="w-full">
        <thead>
          <tr><th className="th">Period</th><th className="th">Employee</th><th className="th">Amount</th><th className="th">Transaction</th><th className="th">Payslip</th></tr>
        </thead>
        <tbody>
          {executed.flatMap((b) =>
            b.lines.map((l) => {
              const e = employees.find((x) => x.id === l.employeeId);
              if (!e) return null;
              return (
                <tr key={`${b.id}-${l.employeeId}`}>
                  <td className="td">{b.period}</td>
                  <td className="td">{e.name}</td>
                  <td className="td">
                    {fmt(l.amount, l.asset)}
                    {l.bonus && <span className="block text-xs text-slate-400">+{fmt(l.bonus.amount, l.asset)} vested</span>}
                  </td>
                  <td className="td">
                    <a className="text-xs text-brand hover:underline" href={`${config.explorerUrl}${b.txHash}`} target="_blank" rel="noreferrer">
                      {shortAddr(b.txHash ?? "", 8)}
                    </a>
                  </td>
                  <td className="td">
                    <button className="btn-ghost px-2 py-1 text-xs" onClick={() => exportPayslip(b, e, treasury)}>PDF</button>
                  </td>
                </tr>
              );
            }),
          )}
        </tbody>
      </table>
      {!executed.length && <p className="text-sm text-slate-400">No executed payrolls yet.</p>}
    </div>
  );
}
