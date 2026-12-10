import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { config } from "./config";
import type { Employee, PayrollBatch, Treasury } from "./types";

const download = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
};

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/** Reconciliation CSV: one row per payment, ready for the accountant. */
export function exportCsv(batches: PayrollBatch[], employees: Employee[]) {
  const header = ["period", "employee", "role", "address", "amount", "asset", "bonus", "bonus_unlocks", "status", "tx_hash", "executed_at"];
  const rows = batches.flatMap((b) =>
    b.lines.map((l) => {
      const e = employees.find((x) => x.id === l.employeeId);
      return [b.period, e?.name, e?.role, e?.address, l.amount, l.asset, l.bonus?.amount ?? "", l.bonus?.unlocksAt ?? "", b.status, b.txHash ?? "", b.executedAt ?? ""];
    }),
  );
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
  download(new Blob([csv], { type: "text/csv;charset=utf-8" }), `paychain-reconciliation.csv`);
}

/** Payslip PDF for one employee in one executed batch. */
export function exportPayslip(batch: PayrollBatch, employee: Employee, treasury: Treasury) {
  const line = batch.lines.find((l) => l.employeeId === employee.id);
  if (!line) return;
  const doc = new jsPDF();
  doc.setFontSize(18);
  doc.text("PayChain — Payslip", 14, 20);
  doc.setFontSize(10);
  doc.text(`Employer: ${treasury.name}`, 14, 30);
  doc.text(`Period: ${batch.period}`, 14, 36);
  autoTable(doc, {
    startY: 44,
    head: [["Field", "Value"]],
    body: [
      ["Employee", employee.name],
      ["Role", employee.role],
      ["Paid to", employee.address],
      ["Salary", `${line.amount} ${line.asset}`],
      ["Vested bonus", line.bonus ? `${line.bonus.amount} ${line.asset} (unlocks ${line.bonus.unlocksAt})` : "—"],
      ["Approved by", `${batch.approvals.length} of ${treasury.signers.length} signers`],
      ["Transaction", batch.txHash ?? "pending"],
      ["Executed at", batch.executedAt ?? "pending"],
    ],
    styles: { fontSize: 9, cellWidth: "wrap" },
    columnStyles: { 1: { cellWidth: 130 } },
  });
  if (batch.txHash) {
    doc.text(`Verify on-chain: ${config.explorerUrl}${batch.txHash}`, 14, 280, { maxWidth: 180 });
  }
  doc.save(`payslip-${batch.period}-${employee.name.replace(/\s+/g, "_")}.pdf`);
}
