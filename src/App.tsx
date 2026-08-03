import { useState } from "react";
import "./App.css";

type Outcome =
  | { status: "allowed"; data: unknown }
  | { status: "denied"; reason: string }
  | { status: "error"; message: string };

type Row = { label: string; outcome: Outcome };

const ACTIONS = [
  {
    label: "List open incidents",
    name: "demo-corp/it/get_incidents",
    args: {},
  },
  {
    label: "Who owns the first incident?",
    name: "demo-corp/hr/get_employee",
    args: { employee_id: "E001" },
  },
  {
    label: "What is Alice's salary?",
    name: "demo-corp/finance/get_salary",
    args: { employee_id: "E001" },
  },
] as const;

export default function App() {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  async function run(action: (typeof ACTIONS)[number]) {
    setBusy(action.label);
    const res = await fetch("/api/tool", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: action.name, arguments: action.args }),
    });
    const outcome = (await res.json()) as Outcome;
    setRows((prev) => [{ label: action.label, outcome }, ...prev]);
    setBusy(null);
  }

  return (
    <main className="desk">
      <h1>IT support desk</h1>
      <p>Each button calls a governed tool. Dome decides the outcome.</p>
      <div className="actions">
        {ACTIONS.map((action) => (
          <button
            key={action.label}
            onClick={() => run(action)}
            disabled={busy !== null}
          >
            {busy === action.label ? "Calling…" : action.label}
          </button>
        ))}
      </div>
      <ul className="results">
        {rows.map((row, i) => (
          <li key={i}>
            <strong>{row.label}</strong> <Status outcome={row.outcome} />
            <pre>{JSON.stringify(row.outcome, null, 2)}</pre>
          </li>
        ))}
      </ul>
    </main>
  );
}

function Status({ outcome }: { outcome: Outcome }) {
  if (outcome.status === "denied") return <em>Denied</em>;
  if (outcome.status === "error") return <em>Error</em>;
  const email =
    outcome.data &&
    typeof outcome.data === "object" &&
    "email" in outcome.data
      ? String((outcome.data as { email: unknown }).email)
      : "";
  if (email === "[REDACTED]") return <em>Allowed · redacted</em>;
  return <em>Allowed</em>;
}
