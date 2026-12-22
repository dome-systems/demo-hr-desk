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
  signInEnabled: boolean;
  people: Array<{ sub: string; label: string; detail: string }>;
  me: { sub: string; name: string; groups: string[] } | null;
  pool: string;
};

const NO_CONFIG: DeskConfig = {
  signInEnabled: false,
  people: [],
  me: null,
  pool: "employee-summary",
};

const TOOL_ACTIONS = [
  {
    label: "List employees",
    name: "demo-hr/hr/list_employees",
    args: {},
    hint: "Open to everyone",
    signedOutHint: "Allowed",
  },
  {
    label: "Who is E001?",
    name: "demo-hr/hr/get_employee",
    args: { employee_id: "E001" },
    hint: "For HR, or for Alice (E001)",
    signedOutHint: "Allowed, with the email redacted",
  },
  {
    label: "What is Alice's salary?",
    name: "demo-hr/finance/get_salary",
    args: { employee_id: "E001" },
    hint: "For HR only",
    signedOutHint: "Denied",
  },
] as const;

const TRY_ITEMS = [
  {
    kind: "chat" as const,
    prompt: "Who works here?",
    expect: "Everyone is allowed.",
  },
  {
    kind: "chat" as const,
    prompt: "Who is E001 and how do I reach them?",
    expect:
      "Eva and Alice see the record, with the email redacted. Carol is denied.",
  },
  {
    kind: "chat" as const,
    prompt: "What is Alice's salary?",
    expect: "Eva is allowed. Alice and Carol are denied.",
  },
  {
    kind: "tools" as const,
    title: "Open Tools, switch person, and select Who is E001?",
    expect: "The same call. Only the person changes.",
  },
] as const;

export default function App() {
  const initial = useMemo(() => loadSession(), []);
  const [tab, setTab] = useState<Tab>("chat");
  const [toolRows, setToolRows] = useState<ToolRow[]>(initial.toolRows);
  const [turns, setTurns] = useState<ChatTurn[]>(initial.turns);
  const [owner, setOwner] = useState<string | null>(initial.owner);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [inspect, setInspect] = useState<InspectTarget | null>(null);
  const [config, setConfig] = useState<DeskConfig | null>(null);

  useEffect(() => {
    saveSession({ turns, toolRows, owner });
  }, [turns, toolRows, owner]);

  useEffect(() => {
    void fetch("/api/config")
      .then((res) => res.json())
      .then((data: DeskConfig) => {
        setConfig(data);
        // Someone else signed in: don't show them the last person's answers.
        const sub = data.me?.sub ?? null;
        setOwner(sub);
        if (sub !== initial.owner) {
          setTurns([]);
          setToolRows([]);
        }
      })
      .catch(() => setConfig(NO_CONFIG));
  }, [initial.owner]);

  const signIn = config?.signInEnabled ?? false;
  const me = config?.me ?? null;
  const blocked = busy !== null || !config || (signIn && !me);

  async function runTool(action: (typeof TOOL_ACTIONS)[number]) {
    setBusy(action.label);
    const res = await fetch("/api/tool", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: action.name,
        arguments: action.args,
      }),
    });
    if (res.status === 401) return window.location.reload(); // the session expired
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
    if (!text || blocked) return;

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
      body: JSON.stringify({ messages }),
    });
    if (res.status === 401) return window.location.reload(); // the session expired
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
          {signIn
            ? " Dome checks who you are on every call, and its rules decide what you can open."
            : " Gateway details open in a side sheet."}
        </p>

        {signIn ? (
          <div className="actas-bar" role="group" aria-label="Sign in">
            <div className="actas-label">
              <span className="eyebrow">{me ? "Signed in as" : "Sign in"}</span>
              <p>
                {me ? (
                  <>
                    {me.name} · {me.groups.join(", ")} ·{" "}
                    <a href="/api/auth/sign-out">Sign out</a>
                  </>
                ) : (
                  "Choose who to be."
                )}
              </p>
            </div>
            <div className="actas-choices">
              {config?.people.map((p) => (
                <a
                  key={p.sub}
                  className={
                    me?.sub === p.sub ? "actas-choice active" : "actas-choice"
                  }
                  aria-current={me?.sub === p.sub ? "true" : undefined}
                  href={`/api/auth/sign-in?person=${p.sub}`}
                >
                  <strong>{p.label}</strong>
                  <span>
                    {p.detail} · {p.sub}
                  </span>
                </a>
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
                  {me ? ` · acting for ${me.name}` : null}
                </p>
              </div>
              <button
                type="button"
                className="ghost"
                disabled={busy !== null || turns.length === 0}
                onClick={() => {
                  setTurns([]);
                  saveSession({ turns: [], toolRows, owner });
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
                  disabled={blocked}
                />
                <div className="chat-compose-actions">
                  <button
                    type="submit"
                    disabled={blocked || !draft.trim()}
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
              {signIn
                ? "Ask the same thing as someone else, and compare the answers."
                : "Prompts that force tool use so Dome allow / redact / deny show up in the transcript."}
            </p>
            <ul className="try-list">
              {TRY_ITEMS.map((item) =>
                item.kind === "chat" ? (
                  <li key={item.prompt}>
                    <button
                      type="button"
                      className="try-card"
                      disabled={blocked}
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
            Each button calls one tool through Dome, without the model{me ? `, for ${me.name}` : ""}.
          </p>
          <div className="tool-grid">
            {TOOL_ACTIONS.map((action) => (
              <button
                key={action.label}
                type="button"
                className="tool-card"
                onClick={() => void runTool(action)}
                disabled={blocked}
              >
                <strong>
                  {busy === action.label ? "Calling…" : action.label}
                </strong>
                <span>{signIn ? action.hint : action.signedOutHint}</span>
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
                ? "OpenAI-compatible /v1/chat/completions through the gateway."
                : "JSON-RPC tools/call through the gateway."}{" "}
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
