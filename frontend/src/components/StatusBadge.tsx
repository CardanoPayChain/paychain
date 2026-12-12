import type { BatchStatus } from "../lib/types";

const meta: Record<BatchStatus, { cls: string; dot: string; label: string }> = {
  pending: {
    cls: "border border-amber-500/30 bg-amber-500/10 text-amber-300",
    dot: "bg-amber-400",
    label: "Needs signatures",
  },
  approved: {
    cls: "border border-sky-500/30 bg-sky-500/10 text-sky-300",
    dot: "bg-sky-400",
    label: "Ready to submit",
  },
  executed: {
    cls: "border border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    dot: "bg-emerald-400",
    label: "Confirmed on-chain",
  },
};

export default function StatusBadge({ status }: { status: BatchStatus }) {
  const m = meta[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${m.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
      {m.label}
    </span>
  );
}
