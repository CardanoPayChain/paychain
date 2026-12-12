export const config = {
  network: import.meta.env.VITE_NETWORK ?? "preprod",
  apiUrl: import.meta.env.VITE_API_URL ?? "https://paychain-worker.cardano-paychain.workers.dev",
  dataMode: (import.meta.env.VITE_DATA_MODE ?? "live") as "mock" | "live",
  explorerUrl:
    import.meta.env.VITE_EXPLORER_URL ?? "https://preprod.cardanoscan.io/transaction/",
};

export const shortAddr = (a: string, n = 10) =>
  a.length > n * 2 ? `${a.slice(0, n)}…${a.slice(-6)}` : a;

export const fmt = (n: number, asset: string) =>
  `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${asset}`;
