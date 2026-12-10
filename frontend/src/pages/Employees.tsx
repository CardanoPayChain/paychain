import { useState, type FormEvent } from "react";
import { useStore } from "../lib/store";
import { fmt, shortAddr } from "../lib/config";
import type { Asset } from "../lib/types";

export default function Employees() {
  const { employees, addEmployee } = useStore();
  const [form, setForm] = useState({ name: "", role: "", address: "", salary: "", asset: "USDM" as Asset });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.name || !form.address.startsWith("addr") || Number(form.salary) <= 0) return;
    addEmployee({ ...form, salary: Number(form.salary) });
    setForm({ name: "", role: "", address: "", salary: "", asset: "USDM" });
  };

  return (
    <div className="grid gap-6 md:grid-cols-3">
      <div className="card md:col-span-2">
        <h1 className="mb-4 text-xl font-semibold">Employees</h1>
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
        <button className="btn-primary w-full justify-center">Add</button>
      </form>
    </div>
  );
}
