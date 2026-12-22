const STORAGE_KEY = "hr-desk.session.v5";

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

export type SessionState = {
  turns: ChatTurn[];
  toolRows: ToolRow[];
  /** Who this chat belongs to, so one person never sees another's. */
  owner: string | null;
};

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function loadSession(): SessionState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { turns: [], toolRows: [], owner: null };
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    return {
      turns: Array.isArray(parsed.turns) ? parsed.turns : [],
      toolRows: Array.isArray(parsed.toolRows) ? parsed.toolRows : [],
      owner: typeof parsed.owner === "string" ? parsed.owner : null,
    };
  } catch {
    return { turns: [], toolRows: [], owner: null };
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
