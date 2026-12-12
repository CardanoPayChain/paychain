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
  const pageWidth = doc.internal.pageSize.getWidth();
  const totalPay = line.amount + (line.bonus?.amount ?? 0);

  // Cardano Deep Navy Header Banner
  doc.setFillColor(12, 21, 43); // #0c152b
  doc.rect(0, 0, pageWidth, 38, "F");
  doc.setFillColor(37, 99, 235); // Cardano Blue accent strip #2563eb
  doc.rect(0, 38, pageWidth, 2, "F");

  // Brand title & Period badge
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.text("PayChain", 14, 18);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(147, 197, 253); // light Cardano blue
  doc.text("NON-CUSTODIAL MULTISIG PAYROLL RECEIPT · CARDANO", 14, 26);

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(`Period: ${batch.period}`, pageWidth - 14, 18, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(186, 230, 253);
  doc.text(`Network: ${config.network.toUpperCase()}`, pageWidth - 14, 26, { align: "right" });

  // Employer & Employee summary cards
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, 48, 88, 30, 2, 2, "FD");
  doc.roundedRect(108, 48, 88, 30, 2, 2, "FD");

  doc.setFontSize(8);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(100, 116, 139);
  doc.text("EMPLOYER / TREASURY", 18, 55);
  doc.text("EMPLOYEE / RECIPIENT", 112, 55);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(treasury.name, 18, 63);
  doc.text(employee.name, 112, 63);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${treasury.threshold}-of-${treasury.signers.length} Plutus V3 Multisig`, 18, 70);
  doc.text(employee.role || "Team Member", 112, 70);

  // Highlighted Compensation Summary Box
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(147, 197, 253);
  doc.roundedRect(14, 85, pageWidth - 28, 22, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(30, 64, 175);
  doc.text("NET DISBURSEMENT", 18, 92);
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(`${totalPay.toLocaleString("en-US")} ${line.asset}`, 18, 101);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  const bonusSummary = line.bonus
    ? `Includes ${line.bonus.amount.toLocaleString("en-US")} ${line.asset} linear vesting bonus`
    : "Direct liquid payout (no vesting lock)";
  doc.text(bonusSummary, pageWidth - 18, 98, { align: "right" });

  // Audit & On-Chain Proof Table
  autoTable(doc, {
    startY: 115,
    head: [["Audit Field", "On-Chain Record"]],
    body: [
      ["Payroll Batch ID", batch.id],
      ["Base Salary", `${line.amount.toLocaleString("en-US")} ${line.asset}`],
      [
        "Vested Bonus (ContractsLibrary)",
        line.bonus ? `${line.bonus.amount.toLocaleString("en-US")} ${line.asset} (unlocks ${line.bonus.unlocksAt})` : "None",
      ],
      ["Treasury Script Address", treasury.scriptAddress],
      ["Recipient Cardano Address", employee.address],
      ["Multisig Approvals", `${batch.approvals.length} of ${treasury.signers.length} authorized board signers`],
      ["Settlement Status", batch.status.toUpperCase()],
      ["Cardano Transaction Hash", batch.txHash ?? "Pending submission"],
      ["Executed Timestamp (UTC)", batch.executedAt ?? "Pending"],
    ],
    theme: "grid",
    headStyles: { fillColor: [12, 21, 43], textColor: [255, 255, 255], fontSize: 9, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    styles: { fontSize: 8.5, cellPadding: 3, textColor: [30, 41, 59], cellWidth: "wrap" },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 54, textColor: [51, 65, 85] },
      1: { cellWidth: 128 },
    },
  });

  // Footer with clickable Explorer link
  const finalY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 220) + 12;
  doc.setDrawColor(226, 232, 240);
  doc.line(14, finalY, pageWidth - 14, finalY);

  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text("Generated by PayChain · Cryptographically verifiable on the Cardano ledger.", 14, finalY + 7);

  if (batch.txHash) {
    const explorerLink = `${config.explorerUrl}${batch.txHash}`;
    doc.setTextColor(37, 99, 235);
    doc.setFont("helvetica", "bold");
    doc.textWithLink("Verify transaction on Cardanoscan ↗", 14, finalY + 14, { url: explorerLink });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(explorerLink, 14, finalY + 20, { maxWidth: pageWidth - 28 });
  }

  doc.save(`payslip-${batch.period}-${employee.name.replace(/\s+/g, "_")}.pdf`);
}
