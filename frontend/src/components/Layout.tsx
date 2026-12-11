import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { CardanoWallet, useWallet } from "@meshsdk/react";
import { config } from "../lib/config";

const links = [
  { to: "/", label: "Treasury" },
  { to: "/employees", label: "Employees" },
  { to: "/payroll/new", label: "New payroll" },
  { to: "/approvals", label: "Approvals" },
  { to: "/reconciliation", label: "Reconciliation" },
];

export default function Layout() {
  const { connected, name, connect, disconnect } = useWallet();
  const [detected, setDetected] = useState<string[]>([]);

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
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-brand font-bold text-ink">P</div>
            <span className="text-lg font-semibold">PayChain</span>
            <span className="rounded-full border border-line px-2 py-0.5 text-xs text-slate-400">
              {config.network}
              {config.dataMode === "mock" && " · demo data"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!connected &&
              detected.map((w) => (
                <button
                  key={w}
                  type="button"
                  className="btn-ghost text-xs capitalize"
                  onClick={() => connect(w)}
                >
                  Connect {w}
                </button>
              ))}
            {connected && (
              <button type="button" className="btn-ghost text-xs" onClick={() => disconnect()}>
                Connected: {name} (disconnect)
              </button>
            )}
            <CardanoWallet isDark />
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 px-6">
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.to === "/"}
              className={({ isActive }) =>
                `border-b-2 px-3 py-2 text-sm ${isActive ? "border-brand text-white" : "border-transparent text-slate-400 hover:text-white"}`
              }
            >
              {l.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">
        <Outlet />
      </main>
    </div>
  );
}
