import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useWallet } from "@meshsdk/react";
import { config, shortAddr } from "../lib/config";
import { useStore } from "../lib/store";

interface DetectedWallet {
  key: string;
  name: string;
  icon?: string;
}

const links = [
  { to: "/", label: "Treasury" },
  { to: "/employees", label: "Employees" },
  { to: "/payroll/new", label: "New payroll" },
  { to: "/approvals", label: "Approvals" },
  { to: "/reconciliation", label: "Reconciliation" },
];

export default function Layout() {
  const { connected, name, wallet, connect, disconnect } = useWallet();
  const { batches, loading, error } = useStore();
  const [detected, setDetected] = useState<DetectedWallet[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [connectingKey, setConnectingKey] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [connectedAddr, setConnectedAddr] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const openCount = batches.filter((b) => b.status !== "executed").length;

  useEffect(() => {
    const scan = () => {
      const cardano = (
        window as unknown as {
          cardano?: Record<string, { enable?: unknown; name?: string; icon?: string }>;
        }
      ).cardano;
      if (!cardano) return;
      const list = Object.keys(cardano)
        .filter((k) => typeof cardano[k]?.enable === "function")
        .map((k) => ({
          key: k,
          name: cardano[k]?.name || k,
          icon: cardano[k]?.icon,
        }));
      setDetected(list);
    };
    scan();
    const t = setTimeout(scan, 800);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!connected || !wallet) {
      setConnectedAddr(null);
      return;
    }
    let cancelled = false;
    wallet
      .getChangeAddress()
      .then((addr) => {
        if (!cancelled) setConnectedAddr(addr);
      })
      .catch(() => {
        if (!cancelled) setConnectedAddr(null);
      });
    return () => {
      cancelled = true;
    };
  }, [connected, wallet]);

  useEffect(() => {
    const onClickOutside = (ev: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const handleConnect = async (wKey: string) => {
    setWalletError(null);
    setConnectingKey(wKey);
    try {
      await connect(wKey);
      setMenuOpen(false);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : "Could not connect wallet");
    } finally {
      setConnectingKey(null);
    }
  };

  const activeWalletMeta = detected.find((w) => w.key === name || w.name.toLowerCase() === name?.toLowerCase());

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-ink/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#2563eb] to-[#38bdf8] font-bold text-white shadow-md shadow-blue-600/30">
              P
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-semibold tracking-tight">PayChain</span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />
                  Cardano {config.network} · {config.dataMode === "mock" ? "demo data" : "live"}
                </span>
              </div>
              <p className="text-xs text-slate-400">Non-Custodial M-of-N Multisig Payroll &amp; Vesting</p>
            </div>
          </div>

          <div className="relative" ref={menuRef}>
            {connected ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMenuOpen((o) => !o)}
                  className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-sky-500/35 bg-panel px-3.5 py-2 text-xs font-medium text-slate-100 shadow-sm transition hover:border-sky-400/60"
                >
                  {activeWalletMeta?.icon ? (
                    <img src={activeWalletMeta.icon} alt={name} className="h-4 w-4 rounded-sm" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  )}
                  <span className="capitalize font-semibold">{activeWalletMeta?.name ?? name}</span>
                  {connectedAddr && (
                    <code className="rounded bg-ink/80 px-1.5 py-0.5 font-mono text-[11px] text-sky-300">
                      {shortAddr(connectedAddr, 6)}
                    </code>
                  )}
                  <span className="text-slate-400">▾</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="btn-primary px-4 py-2 text-xs sm:text-sm"
              >
                <span className="h-2 w-2 rounded-full bg-cyan-300" />
                Connect Cardano Wallet
                <span className="opacity-75">▾</span>
              </button>
            )}

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-72 rounded-2xl border border-line bg-panel p-3 shadow-2xl shadow-black/60">
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {connected ? "Switch or Disconnect" : "Select CIP-30 Wallet"}
                  </span>
                  <span className="text-[11px] text-sky-400">Preprod</span>
                </div>

                {walletError && (
                  <p className="mb-2 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-200">
                    {walletError}
                  </p>
                )}

                {!detected.length ? (
                  <div className="rounded-xl border border-dashed border-line p-3 text-center text-xs text-slate-400">
                    No CIP-30 wallet extension detected. Install <b>Lace</b>, <b>Eternl</b>, or <b>Seedelf</b> on Preprod.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {detected.map((w) => {
                      const isCurrent = connected && (w.key === name || w.name.toLowerCase() === name?.toLowerCase());
                      const isBusy = connectingKey === w.key;
                      return (
                        <button
                          key={w.key}
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleConnect(w.key)}
                          className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-left text-sm transition ${
                            isCurrent
                              ? "border-sky-500/50 bg-sky-500/10 text-white"
                              : "border-line/70 bg-ink/50 text-slate-200 hover:border-blue-500/40 hover:bg-line/60"
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            {w.icon ? (
                              <img src={w.icon} alt={w.name} className="h-5 w-5 rounded" />
                            ) : (
                              <span className="grid h-5 w-5 place-items-center rounded bg-brand/20 text-[10px] font-bold text-sky-300">
                                ₳
                              </span>
                            )}
                            <span className="capitalize font-medium">{w.name}</span>
                          </span>
                          <span className="text-xs text-slate-400">
                            {isBusy ? "Connecting…" : isCurrent ? "Connected ✓" : "Connect →"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {connected && (
                  <button
                    type="button"
                    onClick={() => {
                      disconnect();
                      setMenuOpen(false);
                    }}
                    className="mt-2.5 w-full cursor-pointer rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-200 transition hover:bg-red-500/20"
                  >
                    Disconnect wallet
                  </button>
                )}
              </div>
            )}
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
