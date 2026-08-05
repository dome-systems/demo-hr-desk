import {
  type ActAsIdentity,
  actAsHeaderValue,
} from "./actas.js";
import {
  type CallTrace,
  missingConfigTrace,
  redactActAs,
  redactBearer,
} from "./types.js";

const DEFAULT_POOL = "employee-summary";

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: unknown;
  tool_call_id?: string;
};

export async function chatCompletion(options: {
  prompt?: string;
  messages?: ChatMessage[];
  pool?: string;
  tools?: unknown[];
  actAs?: ActAsIdentity | null;
}): Promise<CallTrace> {
  const base = process.env.DOME_GATEWAY_URL;
  const token = process.env.DOME_TOKEN;
  const pool = options.pool || process.env.DOME_POOL || DEFAULT_POOL;

  const messages = resolveMessages(options);
  const requestBody: Record<string, unknown> = {
    model: pool,
    messages,
  };
  if (options.tools?.length) {
    requestBody.tools = options.tools;
    requestBody.tool_choice = "auto";
  }

  if (!base || !token) {
    return missingConfigTrace(
      base
        ? `${base.replace(/\/$/, "")}/v1/chat/completions`
        : "(DOME_GATEWAY_URL missing)",
      requestBody,
    );
  }

  const url = `${base.replace(/\/$/, "")}/v1/chat/completions`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const displayHeaders: Record<string, string> = {
    Authorization: redactBearer(token),
    "Content-Type": "application/json",
  };

  if (options.actAs) {
    const signed = actAsHeaderValue(options.actAs);
    if (signed) {
      headers["X-Dome-Act-As"] = signed;
      displayHeaders["X-Dome-Act-As"] = redactActAs(signed);
    }
  }

  const request = {
    method: "POST" as const,
    url,
    headers: displayHeaders,
    body: requestBody,
  };

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(requestBody),
  });

  let responseBody: unknown;
  const text = await res.text();
  try {
    responseBody = JSON.parse(text);
  } catch {
    responseBody = text;
  }

  const outcome = outcomeFromChat(res.status, responseBody);
  return {
    request,
    response: { httpStatus: res.status, body: responseBody },
    outcome,
  };
}

function resolveMessages(options: {
  prompt?: string;
  messages?: ChatMessage[];
}): ChatMessage[] {
  if (options.messages?.length) {
    return options.messages;
  }
  const prompt = options.prompt?.trim();
  if (!prompt) {
    throw new Error("prompt or messages is required");
  }
  return [{ role: "user", content: prompt }];
}

function outcomeFromChat(
  status: number,
  body: unknown,
): CallTrace["outcome"] {
  const record =
    body && typeof body === "object" ? (body as Record<string, unknown>) : null;

  if (status === 200 && record && Array.isArray(record.choices)) {
    const choice = record.choices[0] as
      | {
          message?: {
            content?: string | null;
            tool_calls?: unknown[];
          };
          finish_reason?: string | null;
        }
      | undefined;
    return {
      status: "allowed",
      data: {
        model: record.model,
        content: choice?.message?.content ?? null,
        tool_calls: choice?.message?.tool_calls ?? [],
        finish_reason: choice?.finish_reason ?? null,
        usage: record.usage ?? null,
      },
    };
  }

  const message = extractErrorMessage(status, body, record);

  if (
    status === 403 ||
    status === 401 ||
    status === 429 ||
    /denied|permission|forbidden|quota/i.test(message)
  ) {
    return { status: "denied", reason: message };
  }

  return { status: "error", message };
}

function extractErrorMessage(
  status: number,
  body: unknown,
  record: Record<string, unknown> | null,
): string {
  const err = record?.error;
  if (err && typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  if (typeof record?.message === "string") return record.message;
  if (typeof body === "string" && body.trim()) return body;
  return `HTTP ${status}`;
}
