export type ToolOutcome =
  | { status: "allowed"; data: unknown }
  | { status: "denied"; reason: string }
  | { status: "error"; message: string };

export async function callTool(
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolOutcome> {
  const base = process.env.DOME_GATEWAY_URL;
  const token = process.env.DOME_TOKEN;
  if (!base || !token) {
    return {
      status: "error",
      message: "DOME_GATEWAY_URL and DOME_TOKEN are required",
    };
  }

  const res = await fetch(`${base.replace(/\/$/, "")}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });

  const body = (await res.json()) as {
    error?: { message?: string; data?: { reason?: string } };
    result?: {
      isError?: boolean;
      structuredContent?: unknown;
      content?: Array<{ text?: string }>;
    };
  };

  if (body.error) {
    const reason =
      body.error.data?.reason ?? body.error.message ?? "authorization denied";
    return { status: "denied", reason };
  }

  const result = body.result ?? {};
  if (result.isError) {
    return {
      status: "error",
      message: result.content?.[0]?.text ?? "tool returned isError",
    };
  }

  const data =
    result.structuredContent ??
    parseTextJson(result.content?.[0]?.text) ??
    result.content;
  return { status: "allowed", data };
}

function parseTextJson(text: unknown) {
  if (typeof text !== "string") return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
