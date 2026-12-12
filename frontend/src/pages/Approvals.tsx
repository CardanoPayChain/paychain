import { useState } from "react";
import { useWallet } from "@meshsdk/react";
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
  const { batches, treasury, employees, approve, resetApprovals, execute } = useStore();
  const { connected, name: walletName } = useWallet();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);

  const open = batches.filter((b) => b.status !== "executed");

  const handleSign = async (batchId: string, pkh: string) => {
    setActionError(null);
    setBusyKey(`${batchId}:${pkh}`);
    try {
      await approve(batchId, pkh);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleExecute = async (batchId: string) => {
    setActionError(null);
    setLastTxHash(null);
    setBusyKey(`${batchId}:execute`);
    try {
      const txHash = await execute(batchId);
      if (txHash) setLastTxHash(txHash);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Multisig Approvals</h1>
          <p className="mt-1 text-sm text-slate-400">
            Connect each board member&apos;s CIP-30 wallet and sign the exact transaction CBOR. Once {treasury.threshold} of {treasury.signers.length} signatures are verified, submit the batch to Cardano Preprod.
          </p>
        </div>
        {config.dataMode === "live" && (
          <span className="rounded-lg border border-line bg-panel px-3 py-1.5 text-xs text-slate-300">
            {connected ? `Active wallet: ${walletName}` : "No wallet connected"}
          </span>
        )}
      </div>

      {config.dataMode === "live" && !connected && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Connect a CIP-30 Preprod board wallet in the top bar before signing a payout batch.
        </div>
      )}

      {actionError && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {actionError}
        </div>
      )}

      {lastTxHash && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          <span>Transaction submitted to Preprod!</span>
          <a
            href={`${config.explorerUrl}${lastTxHash}`}
            target="_blank"
            rel="noreferrer"
            className="font-semibold underline"
          >
            View tx on Cardanoscan ↗
          </a>
        </div>
      )}

      {!open.length ? (
        <div className="card text-center text-sm text-slate-400">
          No batches waiting for approval. Propose a new batch from <b>New payroll</b> to collect signatures.
        </div>
      ) : (
        open.map((b) => {
          const t = batchTotals(b);
          const remaining = Math.max(0, treasury.threshold - b.approvals.length);
          const isExecuting = busyKey === `${b.id}:execute`;
          return (
            <div key={b.id} className="card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">Payroll {b.period} <StatusBadge status={b.status} /></p>
                  <p className="text-sm text-slate-400">
                    {b.lines.length} payments · {fmt(t.USDM, "USDM")} + {fmt(t.ADA, "ADA")}
                  </p>
                </div>
                <p className="text-sm">
                  {b.approvals.length} / {treasury.threshold} signatures
                  {remaining > 0 && (
                    <span className="ml-2 text-xs text-amber-300">
                      ({remaining} more needed)
                    </span>
                  )}
                </p>
              </div>

              <div className="h-2 overflow-hidden rounded-full bg-line">
                <div
                  className="h-full bg-brand transition-all"
                  style={{ width: `${Math.min(100, (b.approvals.length / treasury.threshold) * 100)}%` }}
                />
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

              <div className="flex flex-wrap items-center gap-2">
                {treasury.signers.map((s) => {
                  const signed = b.approvals.includes(s.pkh);
                  const isSigning = busyKey === `${b.id}:${s.pkh}`;
                  return (
                    <button
                      key={s.pkh}
                      className="btn-ghost"
                      disabled={signed || busyKey !== null}
                      onClick={() => handleSign(b.id, s.pkh)}
                    >
                      {signed ? "✓ " : ""}
                      {isSigning ? `Signing as ${s.name}…` : `Sign as ${s.name}`}
                      {config.dataMode === "mock" && !signed && (
                        <span className="text-xs text-slate-500">(demo)</span>
                      )}
                    </button>
                  );
                })}
                {b.approvals.length > 0 && (
                  <button
                    type="button"
                    className="btn-ghost border-slate-700 text-xs text-slate-400 hover:text-white"
                    disabled={busyKey !== null}
                    onClick={async () => {
                      setActionError(null);
                      setBusyKey(`${b.id}:reset`);
                      try {
                        await resetApprovals(b.id);
                      } catch (err) {
                        setActionError(err instanceof Error ? err.message : String(err));
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                  >
                    Reset signatures
                  </button>
                )}
                <button
                  className="btn-primary ml-auto"
                  disabled={b.status !== "approved" || busyKey !== null}
                  title={remaining > 0 ? `Requires ${remaining} more board signature(s)` : undefined}
                  onClick={() => handleExecute(b.id)}
                >
                  {isExecuting ? "Submitting to Preprod…" : "Execute payout"}
                </button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
