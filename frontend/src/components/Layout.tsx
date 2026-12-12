import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { CardanoWallet, useWallet } from "@meshsdk/react";
import { config } from "../lib/config";
import { useStore } from "../lib/store";

const links = [
  { to: "/", label: "Treasury" },
  { to: "/employees", label: "Employees" },
  { to: "/payroll/new", label: "New payroll" },
  { to: "/approvals", label: "Approvals" },
  { to: "/reconciliation", label: "Reconciliation" },
];

export default function Layout() {
  const { connected, name, connect, disconnect } = useWallet();
  const { batches, loading, error } = useStore();
  const [detected, setDetected] = useState<string[]>([]);
  const openCount = batches.filter((b) => b.status !== "executed").length;

  useEffect(() => {
    const scan = () => {
      const cardano = (window as unknown as { cardano?: Record<string, { enable?: unknown }> }).cardano;
      if (!cardano) return;
      const keys = Object.keys(cardano).filter((k) => typeof cardano[k]?.enable === "function");
      setDetected(keys);
    };
    scan();
    const t = setTimeout(scan, 1000);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-ink/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand font-bold text-ink shadow-md shadow-brand/20">
              P
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-semibold tracking-tight">PayChain</span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  {config.network} · {config.dataMode === "mock" ? "demo data" : "live"}
                </span>
              </div>
              <p className="text-xs text-slate-400">Non-Custodial M-of-N Multisig Payroll &amp; Vesting on Cardano</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!connected &&
              detected.map((w) => (
                <button
                  key={w}
                  type="button"
                  className="btn-ghost px-3 py-1.5 text-xs capitalize"
                  onClick={() => connect(w)}
                >
                  Connect {w}
                </button>
              ))}
            {connected && (
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
                onClick={() => disconnect()}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {name} · disconnect
              </button>
            )}
            <CardanoWallet isDark />
          </div>
        </div>

        <nav className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-6">
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.to === "/"}
              className={({ isActive }) =>
                `inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium transition ${
                  isActive ? "border-brand text-white" : "border-transparent text-slate-400 hover:text-slate-100"
                }`
              }
            >
              {l.label}
              {l.to === "/approvals" && openCount > 0 && (
                <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300">
                  {openCount}
                </span>
              )}
            </NavLink>
          ))}
          {loading && <span className="ml-auto text-xs text-slate-500">Syncing Preprod…</span>}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {error && (
          <div className="mb-6 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            Could not sync with Cardano Worker: {error}
          </div>
        )}
        <Outlet />
      </main>
    </div>
  );
}
