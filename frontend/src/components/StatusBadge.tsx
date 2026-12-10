import type { BatchStatus } from "../lib/types";

const styles: Record<BatchStatus, string> = {
  pending: "bg-amber-500/15 text-amber-300",
  approved: "bg-sky-500/15 text-sky-300",
  executed: "bg-emerald-500/15 text-emerald-300",
};

export default function StatusBadge({ status }: { status: BatchStatus }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${styles[status]}`}>{status}</span>;
}
