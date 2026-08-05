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

export async function callTool(
  name: string,
  args: Record<string, unknown> = {},
  actAs?: ActAsIdentity | null,
): Promise<CallTrace> {
  const base = process.env.DOME_GATEWAY_URL;
  const token = process.env.DOME_TOKEN;

  const requestBody = {
    jsonrpc: "2.0" as const,
    id: 1,
    method: "tools/call" as const,
    params: { name, arguments: args },
  };

  if (!base || !token) {
    return missingConfigTrace(
      base ? `${base.replace(/\/$/, "")}/mcp` : "(DOME_GATEWAY_URL missing)",
      requestBody,
    );
  }

  const url = `${base.replace(/\/$/, "")}/mcp`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const displayHeaders: Record<string, string> = {
    Authorization: redactBearer(token),
    "Content-Type": "application/json",
  };

  if (actAs) {
    const signed = actAsHeaderValue(actAs);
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

  const responseBody: unknown = await res.json();
  const body = responseBody as {
    error?: { message?: string; data?: { reason?: string } };
    result?: {
      isError?: boolean;
      structuredContent?: unknown;
      content?: Array<{ text?: string }>;
    };
  };

  let outcome: CallTrace["outcome"];
  if (body.error) {
    const reason =
      body.error.data?.reason ?? body.error.message ?? "authorization denied";
    outcome = { status: "denied", reason };
  } else {
    const result = body.result ?? {};
    if (result.isError) {
      outcome = {
        status: "error",
        message: result.content?.[0]?.text ?? "tool returned isError",
      };
    } else {
      const data =
        result.structuredContent ??
        parseTextJson(result.content?.[0]?.text) ??
        result.content;
      outcome = { status: "allowed", data };
    }
  }

  return {
    request,
    response: { httpStatus: res.status, body: responseBody },
    outcome,
  };
}

function parseTextJson(text: unknown) {
  if (typeof text !== "string") return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
