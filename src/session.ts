const STORAGE_KEY = "hr-desk.session.v4";

export type Outcome =
  | { status: "allowed"; data: unknown }
  | { status: "denied"; reason: string }
  | { status: "error"; message: string };

export type CallTrace = {
  request: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body: unknown;
  };
  response: {
    httpStatus: number;
    body: unknown;
  };
  outcome: Outcome;
};

export type AgentStep =
  | { type: "model"; trace: CallTrace }
  | {
      type: "tool";
      name: string;
      mcpName: string;
      arguments: Record<string, unknown>;
      trace: CallTrace;
    };

export type ToolRow = {
  id: string;
  label: string;
  kind: "tool";
  at: number;
  trace: CallTrace;
};

export type ChatTurn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  at: number;
  steps?: AgentStep[];
};

export type PersonaId = "eva" | "alice" | "carol";

export type SessionState = {
  turns: ChatTurn[];
  toolRows: ToolRow[];
  persona: PersonaId;
};

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function parsePersona(value: unknown): PersonaId {
  if (value === "alice" || value === "carol") return value;
  return "eva";
}

export function loadSession(): SessionState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { turns: [], toolRows: [], persona: "eva" };
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    return {
      turns: Array.isArray(parsed.turns) ? parsed.turns : [],
      toolRows: Array.isArray(parsed.toolRows) ? parsed.toolRows : [],
      persona: parsePersona(parsed.persona),
    };
  } catch {
    return { turns: [], toolRows: [], persona: "eva" };
  }
}

export function saveSession(state: SessionState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota or private mode — ignore.
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
