import { Link } from "react-router-dom";
import { batchTotals, useStore } from "../lib/store";
import { config, fmt, shortAddr } from "../lib/config";
import StatusBadge from "../components/StatusBadge";

export default function Dashboard() {
  const { treasury, batches, employees } = useStore();
  const pending = batches.filter((b) => b.status !== "executed");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{treasury.name}</h1>
          <p className="mt-1 text-sm text-slate-400">
            Plutus V3 {treasury.threshold}-of-{treasury.signers.length || 3} Multisig Treasury ·{" "}
            {treasury.scriptAddress ? (
              <a
                href={`https://preprod.cardanoscan.io/address/${treasury.scriptAddress}`}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-xs text-brand hover:underline"
              >
                {shortAddr(treasury.scriptAddress, 14)} ↗
              </a>
            ) : (
              <span className="font-mono text-xs text-slate-500">Syncing Preprod address…</span>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          {pending.length > 0 && (
            <Link to="/approvals" className="btn-ghost border-amber-500/40 text-amber-200 hover:bg-amber-500/10">
              Sign pending ({pending.length}) →
            </Link>
          )}
          <Link to="/payroll/new" className="btn-primary">+ New payroll batch</Link>
        </div>
      </div>

      {/* How it works — self-explanatory 4-step overview */}
      <div className="grid gap-3 rounded-2xl border border-line bg-panel/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { step: "1", title: "Propose batch", desc: "Pick employees & amounts in ADA or USDM, plus optional vested bonuses." },
          { step: "2", title: `Board co-signs (${treasury.threshold}/${treasury.signers.length})`, desc: "Signers approve the exact CBOR tx via CIP-30; no keys leave wallets." },
          { step: "3", title: "Atomic Preprod payout", desc: "Once quorum is met, anyone submits a single batch tx to Cardano." },
          { step: "4", title: "CSV & PDF audit", desc: "Download accounting ledgers and payslips linked to the tx hash." },
        ].map((item) => (
          <div key={item.step} className="flex gap-3">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand/15 text-xs font-bold text-brand">
              {item.step}
            </span>
            <div>
              <p className="text-xs font-semibold text-slate-100">{item.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{item.desc}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(Object.keys(treasury.balances) as (keyof typeof treasury.balances)[]).map((a) => (
          <div key={a} className="card">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Treasury {a}
            </p>
            <p className="mt-2 text-2xl font-semibold tracking-tight">{fmt(treasury.balances[a], a)}</p>
            <p className="mt-1 text-xs text-slate-500">Locked in Plutus V3 script</p>
          </div>
        ))}
        <div className="card">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Active roster</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight">{employees.length}</p>
          <Link to="/employees" className="mt-1 inline-block text-xs text-brand hover:underline">
            Manage employees →
          </Link>
        </div>
        <div className="card">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Awaiting signatures</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight">{pending.length}</p>
          <Link to="/approvals" className="mt-1 inline-block text-xs text-brand hover:underline">
            Open approvals →
          </Link>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card md:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="font-semibold">Payroll batches</h2>
              <p className="text-xs text-slate-400">Each batch pays multiple employees in one atomic Cardano transaction.</p>
            </div>
            <Link to="/payroll/new" className="btn-ghost px-3 py-1.5 text-xs">+ New batch</Link>
          </div>
          {!batches.length ? (
            <div className="rounded-xl border border-dashed border-line py-8 text-center text-sm text-slate-400">
              No payroll batches yet. Click <b>+ New batch</b> to create your first run.
            </div>
          ) : (
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">Period</th>
                  <th className="th">Total payout</th>
                  <th className="th">Signatures</th>
                  <th className="th">Status &amp; Explorer</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => {
                  const t = batchTotals(b);
                  return (
                    <tr key={b.id} className="hover:bg-white/[0.02]">
                      <td className="td font-medium">{b.period}</td>
                      <td className="td">{[t.USDM && fmt(t.USDM, "USDM"), t.ADA && fmt(t.ADA, "ADA")].filter(Boolean).join(" + ")}</td>
                      <td className="td">{b.approvals.length}/{treasury.threshold}</td>
                      <td className="td">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={b.status} />
                          {b.status !== "executed" && (
                            <Link
                              to="/approvals"
                              className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-xs text-slate-200 hover:border-brand/50 hover:text-brand"
                            >
                              Sign / Execute →
                            </Link>
                          )}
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
          )}
        </div>

        <div className="card">
          <h2 className="font-semibold">Authorized board signers</h2>
          <p className="mt-1 mb-4 text-xs text-slate-400">
            Any {treasury.threshold} of {treasury.signers.length} keys below must co-sign via CIP-30 before funds move.
          </p>
          <ul className="space-y-3">
            {treasury.signers.map((s) => (
              <li key={s.pkh} className="flex items-center justify-between rounded-xl border border-line/70 bg-ink/40 px-3 py-2.5">
                <div>
                  <p className="text-sm font-medium">{s.name}</p>
                  <p className="text-xs text-slate-400">{s.role}</p>
                </div>
                <code className="rounded bg-ink px-2 py-0.5 text-[11px] text-slate-400" title={s.pkh}>
                  {shortAddr(s.pkh, 6)}
                </code>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
