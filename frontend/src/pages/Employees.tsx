import { useState, type FormEvent } from "react";
import { useStore } from "../lib/store";
import { fmt, shortAddr } from "../lib/config";
import type { Asset } from "../lib/types";

export default function Employees() {
  const { employees, addEmployee } = useStore();
  const [form, setForm] = useState({ name: "", role: "", address: "", salary: "", asset: "USDM" as Asset });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!form.name.trim()) {
      setFormError("Please enter the employee's full name.");
      return;
    }
    if (!form.address.trim().startsWith("addr")) {
      setFormError("Please enter a valid Cardano address starting with addr_test1 or addr1.");
      return;
    }
    if (!(Number(form.salary) > 0)) {
      setFormError("Monthly salary must be greater than 0.");
      return;
    }
    setSaving(true);
    try {
      await addEmployee({ ...form, name: form.name.trim(), address: form.address.trim(), salary: Number(form.salary) });
      setForm({ name: "", role: "", address: "", salary: "", asset: "USDM" });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-6 md:grid-cols-3">
      <div className="card md:col-span-2">
        <div className="mb-4">
          <h1 className="text-2xl font-semibold tracking-tight">Employees &amp; Contractors</h1>
          <p className="mt-1 text-sm text-slate-400">
            Everyone on this roster can be paid together in ADA or USDM inside one atomic payroll batch.
          </p>
        </div>
        <table className="w-full">
          <thead>
            <tr><th className="th">Name</th><th className="th">Role</th><th className="th">Wallet</th><th className="th">Monthly salary</th></tr>
          </thead>
          <tbody>
            {employees.map((e) => (
              <tr key={e.id}>
                <td className="td">{e.name}</td>
                <td className="td text-slate-400">{e.role}</td>
                <td className="td"><code className="text-xs">{shortAddr(e.address)}</code></td>
                <td className="td">{fmt(e.salary, e.asset)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={submit} className="card space-y-3">
        <h2 className="font-semibold">Add employee</h2>
        <input className="input" placeholder="Full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="input" placeholder="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} />
        <input className="input" placeholder="addr_test1…" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        <div className="flex gap-2">
          <input className="input" type="number" min="0" placeholder="Salary" value={form.salary} onChange={(e) => setForm({ ...form, salary: e.target.value })} />
          <select className="input w-28" value={form.asset} onChange={(e) => setForm({ ...form, asset: e.target.value as Asset })}>
            <option>USDM</option>
            <option>ADA</option>
          </select>
        </div>
        {formError && (
          <p className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">{formError}</p>
        )}
        <button className="btn-primary w-full justify-center" disabled={saving}>
          {saving ? "Adding…" : "Add"}
        </button>
      </form>
    </div>
  );
}
