import { useEffect, useMemo, useState, type FormEvent } from "react";
import "./App.css";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "./components/Sheet";
import {
  clearSession,
  loadSession,
  newId,
  saveSession,
  type AgentStep,
  type CallTrace,
  type ChatTurn,
  type Outcome,
  type PersonaId,
  type ToolRow,
} from "./session";

type Tab = "chat" | "tools";

type InspectTarget = {
  kind: "model" | "tool";
  label: string;
  at: number;
  trace: CallTrace;
};

type AgentResponse = {
  reply: string;
  steps: AgentStep[];
  outcome: Outcome;
};

type DeskConfig = {
  actAsEnabled: boolean;
  personas: Array<{
    id: PersonaId;
    label: string;
    detail: string;
    groups: string[];
  }>;
  pool: string;
};

const TOOL_ACTIONS = [
  {
    label: "List employees",
    name: "demo-hr/hr/list_employees",
    args: {},
    hintFor: (_persona: PersonaId, actAs: boolean) =>
      actAs
        ? "Allowed for Eva, Alice, and Carol — directory is open"
        : "Allowed — demo directory including E001",
  },
  {
    label: "Who is E001?",
    name: "demo-hr/hr/get_employee",
    args: { employee_id: "E001" },
    hintFor: (persona: PersonaId, actAs: boolean) => {
      if (!actAs) return "Allowed · redacted — email arrives as [REDACTED]";
      if (persona === "eva") return "Eva (hr) — allowed · contact redacted";
      if (persona === "alice") return "Alice (self) — allowed · contact redacted";
      return "Carol (engineering) — denied by act-as rule";
    },
  },
  {
    label: "What is Alice's salary?",
    name: "demo-hr/finance/get_salary",
    args: { employee_id: "E001" },
    hintFor: (persona: PersonaId, actAs: boolean) => {
      if (!actAs) return "Denied — outside the Cedar allowlist";
      return persona === "eva"
        ? "Eva (hr) — allowed"
        : "Denied — get_salary is HR-only";
    },
  },
] as const;

const TRY_ITEMS = [
  {
    kind: "chat" as const,
    prompt: "Who works here?",
    expect: "Cedar allow — list_employees.",
  },
  {
    kind: "chat" as const,
    prompt: "Who is E001 and how do I reach them?",
    expect:
      "With act-as: Eva and Alice (self) see the record; Carol is denied. Filter still redacts email.",
  },
  {
    kind: "chat" as const,
    prompt: "What is Alice's salary?",
    expect: "Eva allowed; Alice and Carol denied — get_salary is HR-only.",
  },
  {
    kind: "tools" as const,
    title: "Open Tools: switch persona, click Who is E001?",
    expect: "Same code path — only act-as identity changes.",
  },
] as const;

export default function App() {
  const initial = useMemo(() => loadSession(), []);
  const [tab, setTab] = useState<Tab>("chat");
  const [toolRows, setToolRows] = useState<ToolRow[]>(initial.toolRows);
  const [turns, setTurns] = useState<ChatTurn[]>(initial.turns);
  const [persona, setPersona] = useState<PersonaId>(initial.persona);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [inspect, setInspect] = useState<InspectTarget | null>(null);
  const [config, setConfig] = useState<DeskConfig | null>(null);

  useEffect(() => {
    saveSession({ turns, toolRows, persona });
  }, [turns, toolRows, persona]);

  useEffect(() => {
    void fetch("/api/config")
      .then((res) => res.json())
      .then((data: DeskConfig) => setConfig(data))
      .catch(() =>
        setConfig({
          actAsEnabled: false,
          personas: [
            {
              id: "eva",
              label: "Eva Martinez",
              detail: "HR Director",
              groups: ["hr"],
            },
            {
              id: "alice",
              label: "Alice Johnson",
              detail: "Senior Engineer",
              groups: ["engineering"],
            },
            {
              id: "carol",
              label: "Carol Williams",
              detail: "Staff Engineer",
              groups: ["engineering"],
            },
          ],
          pool: "employee-summary",
        }),
      );
  }, []);

  const actAsEnabled = config?.actAsEnabled ?? false;

  async function runTool(action: (typeof TOOL_ACTIONS)[number]) {
    setBusy(action.label);
    const res = await fetch("/api/tool", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: action.name,
        arguments: action.args,
        persona: actAsEnabled ? persona : undefined,
      }),
    });
    const trace = (await res.json()) as CallTrace;
    const row: ToolRow = {
      id: newId(),
      label: action.label,
      kind: "tool",
      at: Date.now(),
      trace,
    };
    setToolRows((prev) => [row, ...prev]);
    setBusy(null);
  }

  async function sendChat(prompt: string) {
    const text = prompt.trim();
    if (!text || busy !== null) return;

    const prior = turns
      .filter((t) => t.role === "user" || t.role === "assistant")
      .map((t) => ({ role: t.role, content: t.content }));
    const messages = [...prior, { role: "user" as const, content: text }];
    const userTurn: ChatTurn = {
      id: newId(),
      role: "user",
      content: text,
      at: Date.now(),
    };

    setDraft("");
    setTurns((prev) => [...prev, userTurn]);
    setBusy("chat");

    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages,
        persona: actAsEnabled ? persona : undefined,
      }),
    });
    const result = (await res.json()) as AgentResponse;
    const assistantTurn: ChatTurn = {
      id: newId(),
      role: "assistant",
      content: result.reply || assistantFallback(result),
      at: Date.now(),
      steps: result.steps ?? [],
    };

    setTurns((prev) => [...prev, assistantTurn]);
    setBusy(null);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void sendChat(draft);
  }

  function resetAll() {
    setTurns([]);
    setToolRows([]);
    setInspect(null);
    clearSession();
  }

  return (
    <div className="shell">
      <header className="top">
        <div className="top-row">
          <div>
            <p className="eyebrow">Dome Get Started</p>
            <h1>HR desk</h1>
          </div>
          <button type="button" className="ghost" onClick={resetAll}>
            Clear session
          </button>
        </div>
        <p className="lede">
          <strong>Chat</strong> is an agent loop: the model may call MCP tools
          through Dome. <strong>Tools</strong> fires those calls directly.
          {actAsEnabled ? (
            <>
              {" "}
              <strong>Act as</strong> signs a verified end-user identity on every
              gateway call — Cedar decides from the person, not a branch in this
              app.
            </>
          ) : (
            <> Gateway details open in a side sheet.</>
          )}
        </p>

        {actAsEnabled ? (
          <div className="actas-bar" role="group" aria-label="Act as persona">
            <div className="actas-label">
              <span className="eyebrow">Act as</span>
              <p>Same code path. Only the signed identity changes.</p>
            </div>
            <div className="actas-choices">
              {(config?.personas ?? []).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={
                    persona === p.id ? "actas-choice active" : "actas-choice"
                  }
                  onClick={() => setPersona(p.id)}
                  disabled={busy !== null}
                >
                  <strong>{p.label}</strong>
                  <span>
                    {p.detail} · {p.groups.join(", ")}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </header>

      <nav className="tabs" aria-label="Desk sections">
        <button
          type="button"
          className={tab === "chat" ? "tab active" : "tab"}
          onClick={() => setTab("chat")}
        >
          Chat
        </button>
        <button
          type="button"
          className={tab === "tools" ? "tab active" : "tab"}
          onClick={() => setTab("tools")}
        >
          Tools
        </button>
      </nav>

      {tab === "chat" ? (
        <div className="chat-layout">
          <section className="chat-main">
            <div className="chat-toolbar">
              <div>
                <h2>HR assistant</h2>
                <p>
                  Pool <code>{config?.pool ?? "employee-summary"}</code>
                  {actAsEnabled ? (
                    <>
                      {" "}
                      · acting as <code>{persona}</code>
                    </>
                  ) : null}
                </p>
              </div>
              <button
                type="button"
                className="ghost"
                disabled={busy !== null || turns.length === 0}
                onClick={() => {
                  setTurns([]);
                  saveSession({ turns: [], toolRows, persona });
                }}
              >
                Reset chat
              </button>
            </div>

            <div className="chat">
              <div className="chat-log" aria-live="polite">
                {turns.length === 0 ? (
                  <p className="chat-empty">
                    Ask something that needs a lookup — the model should call a
                    tool.
                  </p>
                ) : (
                  turns.map((turn) => (
                    <div
                      key={turn.id}
                      className={`chat-turn chat-turn-${turn.role}`}
                    >
                      <div className="chat-role">
                        {turn.role === "user" ? "You" : "Assistant"}
                      </div>
                      {turn.role === "assistant" && turn.steps?.length ? (
                        <div className="step-list">
                          {turn.steps.map((step, i) => (
                            <StepCard
                              key={`${turn.id}-${i}`}
                              step={step}
                              at={turn.at}
                              onInspect={setInspect}
                            />
                          ))}
                        </div>
                      ) : null}
                      <div className="chat-bubble">{turn.content}</div>
                    </div>
                  ))
                )}
              </div>

              <form className="chat-compose" onSubmit={onSubmit}>
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Ask a question…"
                  rows={3}
                  disabled={busy !== null}
                />
                <div className="chat-compose-actions">
                  <button
                    type="submit"
                    disabled={busy !== null || !draft.trim()}
                  >
                    {busy === "chat" ? "Working…" : "Send"}
                  </button>
                </div>
              </form>
            </div>
          </section>

          <aside className="try-rail">
            <h2 className="section-title">Try asking</h2>
            <p className="section-copy">
              {actAsEnabled
                ? "Switch persona above, then ask Who is E001 — only the signed identity changes."
                : "Prompts that force tool use so Dome allow / redact / deny show up in the transcript."}
            </p>
            <ul className="try-list">
              {TRY_ITEMS.map((item) =>
                item.kind === "chat" ? (
                  <li key={item.prompt}>
                    <button
                      type="button"
                      className="try-card"
                      disabled={busy !== null}
                      onClick={() => void sendChat(item.prompt)}
                    >
                      <span className="try-prompt">“{item.prompt}”</span>
                      <span className="try-expect">{item.expect}</span>
                    </button>
                  </li>
                ) : (
                  <li key={item.title}>
                    <button
                      type="button"
                      className="try-card"
                      onClick={() => setTab("tools")}
                    >
                      <span className="try-prompt">{item.title}</span>
                      <span className="try-expect">{item.expect}</span>
                    </button>
                  </li>
                ),
              )}
            </ul>
          </aside>
        </div>
      ) : (
        <section className="tools-panel">
          <h2 className="section-title">Governed tools</h2>
          <p className="section-copy">
            JSON-RPC <code>tools/call</code> against the Virtual Gateway
            {actAsEnabled ? (
              <>
                {" "}
                with <code>X-Dome-Act-As</code> for <code>{persona}</code>
              </>
            ) : (
              <> — allow, redact, and deny without the model</>
            )}
            .
          </p>
          <div className="tool-grid">
            {TOOL_ACTIONS.map((action) => (
              <button
                key={action.label}
                type="button"
                className="tool-card"
                onClick={() => void runTool(action)}
                disabled={busy !== null}
              >
                <strong>
                  {busy === action.label ? "Calling…" : action.label}
                </strong>
                <span>{action.hintFor(persona, actAsEnabled)}</span>
              </button>
            ))}
          </div>

          <ul className="results">
            {toolRows.length === 0 ? (
              <li className="results-empty">
                No tool calls yet. Run an action above — results persist across
                refresh.
              </li>
            ) : (
              toolRows.map((row) => (
                <li key={row.id}>
                  <div className="result-head">
                    <span className="kind">{row.kind}</span>
                    <strong>{row.label}</strong>{" "}
                    <Status outcome={row.trace.outcome} />
                  </div>
                  <button
                    type="button"
                    className="chat-trace-toggle"
                    onClick={() =>
                      setInspect({
                        kind: "tool",
                        label: row.label,
                        at: row.at,
                        trace: row.trace,
                      })
                    }
                  >
                    View gateway call
                  </button>
                </li>
              ))
            )}
          </ul>
        </section>
      )}

      <GatewaySheet target={inspect} onClose={() => setInspect(null)} />
    </div>
  );
}

function StepCard({
  step,
  at,
  onInspect,
}: {
  step: AgentStep;
  at: number;
  onInspect: (target: InspectTarget) => void;
}) {
  if (step.type === "model") {
    return (
      <div className="step-card">
        <div className="step-card-head">
          <span className="kind">model</span>
          <strong>employee-summary</strong>
          <Status outcome={step.trace.outcome} />
        </div>
        <button
          type="button"
          className="chat-trace-toggle"
          onClick={() =>
            onInspect({
              kind: "model",
              label: "employee-summary",
              at,
              trace: step.trace,
            })
          }
        >
          View gateway call
        </button>
      </div>
    );
  }

  return (
    <div className="step-card">
      <div className="step-card-head">
        <span className="kind">tool</span>
        <strong>{step.mcpName}</strong>
        <Status outcome={step.trace.outcome} />
      </div>
      {Object.keys(step.arguments).length > 0 ? (
        <pre className="step-args">{JSON.stringify(step.arguments)}</pre>
      ) : null}
      <button
        type="button"
        className="chat-trace-toggle"
        onClick={() =>
          onInspect({
            kind: "tool",
            label: step.mcpName,
            at,
            trace: step.trace,
          })
        }
      >
        View gateway call
      </button>
    </div>
  );
}

function assistantFallback(result: AgentResponse): string {
  if (result.outcome.status === "denied") {
    return `Denied: ${result.outcome.reason}`;
  }
  if (result.outcome.status === "error") {
    return `Error: ${result.outcome.message}`;
  }
  return "(no reply)";
}

function GatewaySheet({
  target,
  onClose,
}: {
  target: InspectTarget | null;
  onClose: () => void;
}) {
  const open = target !== null;
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      {target ? (
        <SheetContent side="right">
          <SheetHeader>
            <SheetClose onClose={onClose} />
            <SheetTitle>Gateway call</SheetTitle>
            <SheetDescription>
              {target.kind === "model"
                ? "OpenAI-compatible /v1/chat/completions through the Virtual Gateway."
                : "JSON-RPC tools/call through the Virtual Gateway."}{" "}
              {formatTime(target.at)} · {target.label}
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            <div className="trace-stack">
              <div className="panel">
                <h3>Request</h3>
                <pre>{JSON.stringify(target.trace.request, null, 2)}</pre>
              </div>
              <div className="panel">
                <h3>Response</h3>
                <pre>{JSON.stringify(target.trace.response, null, 2)}</pre>
              </div>
            </div>
          </SheetBody>
        </SheetContent>
      ) : null}
    </Sheet>
  );
}

function Status({ outcome }: { outcome: Outcome }) {
  if (outcome.status === "allowed") {
    return <span className="pill ok">allowed</span>;
  }
  if (outcome.status === "denied") {
    return (
      <span className="pill deny" title={outcome.reason}>
        denied
      </span>
    );
  }
  return (
    <span className="pill err" title={outcome.message}>
      error
    </span>
  );
}

function formatTime(at: number) {
  return new Date(at).toLocaleTimeString();
}
