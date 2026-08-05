export type CallOutcome =
  | { status: "allowed"; data: unknown }
  | { status: "denied"; reason: string }
  | { status: "error"; message: string };

export type CallTrace = {
  request: {
    method: "POST";
    url: string;
    headers: Record<string, string>;
    body: unknown;
  };
  response: {
    httpStatus: number;
    body: unknown;
  };
  outcome: CallOutcome;
};

export function redactBearer(token: string) {
  if (token.length <= 12) return "Bearer <redacted>";
  return `Bearer ${token.slice(0, 6)}…${token.slice(-4)}`;
}

export function redactActAs(header: string) {
  if (header.length <= 16) return "<signed act-as>";
  return `${header.slice(0, 12)}…(${header.length} chars)`;
}

export function missingConfigTrace(
  url: string,
  body: unknown,
): CallTrace {
  return {
    request: {
      method: "POST",
      url,
      headers: {
        Authorization: "Bearer <missing>",
        "Content-Type": "application/json",
      },
      body,
    },
    response: { httpStatus: 0, body: null },
    outcome: {
      status: "error",
      message: "DOME_GATEWAY_URL and DOME_TOKEN are required",
    },
  };
}
