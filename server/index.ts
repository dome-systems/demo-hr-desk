import "dotenv/config";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  actAsEnabled,
  PERSONAS,
  resolvePersona,
  type PersonaId,
} from "./actas.js";
import { runAgent } from "./agent.js";
import { callTool } from "./dome.js";

const app = new Hono();

app.use("/api/*", cors());

app.get("/api/health", (c) => c.json({ ok: true }));

app.get("/api/config", (c) =>
  c.json({
    actAsEnabled: actAsEnabled(),
    personas: Object.values(PERSONAS).map((p) => ({
      id: p.id,
      label: p.label,
      detail: p.detail,
      groups: p.groups,
    })),
    pool: process.env.DOME_POOL || "employee-summary",
  }),
);

function resolveActAs(persona: unknown) {
  if (!actAsEnabled()) {
    return { ok: true as const, identity: null };
  }
  const identity = resolvePersona(persona);
  if (!identity) {
    return {
      ok: false as const,
      error: 'persona is required when DOME_ACTAS_SECRET is set ("eva" | "alice" | "carol")',
    };
  }
  return { ok: true as const, identity };
}

app.post("/api/tool", async (c) => {
  const body = await c.req.json<{
    name?: string;
    arguments?: Record<string, unknown>;
    persona?: PersonaId | string;
  }>();
  if (typeof body.name !== "string" || !body.name) {
    return c.json({ status: "error", message: "name is required" }, 400);
  }

  const actAs = resolveActAs(body.persona);
  if (!actAs.ok) {
    return c.json({ status: "error", message: actAs.error }, 400);
  }

  const trace = await callTool(body.name, body.arguments ?? {}, actAs.identity);
  return c.json(trace);
});

app.post("/api/chat", async (c) => {
  const body = await c.req.json<{
    prompt?: string;
    messages?: { role: string; content: string }[];
    pool?: string;
    persona?: PersonaId | string;
  }>();

  const actAs = resolveActAs(body.persona);
  if (!actAs.ok) {
    return c.json(
      {
        reply: actAs.error,
        steps: [],
        outcome: { status: "error", message: actAs.error },
      },
      400,
    );
  }

  const history = Array.isArray(body.messages)
    ? body.messages.filter(
        (m): m is { role: "user" | "assistant"; content: string } =>
          !!m &&
          typeof m.content === "string" &&
          m.content.trim().length > 0 &&
          (m.role === "user" || m.role === "assistant"),
      )
    : [];

  if (!history.length && (typeof body.prompt !== "string" || !body.prompt.trim())) {
    return c.json(
      { status: "error", message: "prompt or messages is required" },
      400,
    );
  }

  const messages =
    history.length > 0
      ? history
      : [{ role: "user" as const, content: body.prompt!.trim() }];

  try {
    const result = await runAgent({
      messages,
      pool: body.pool,
      actAs: actAs.identity,
    });
    return c.json(result);
  } catch (err) {
    return c.json(
      {
        reply: err instanceof Error ? err.message : "chat failed",
        steps: [],
        outcome: {
          status: "error",
          message: err instanceof Error ? err.message : "chat failed",
        },
      },
      400,
    );
  }
});

const port = Number(process.env.PORT ?? 3001);

serve({ fetch: app.fetch, port }, () => {
  console.log(`proxy listening on http://localhost:${port}`);
});
