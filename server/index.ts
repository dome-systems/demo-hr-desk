import "dotenv/config";
import { serve } from "@hono/node-server";
import { Hono, type Context } from "hono";
import { finishSignIn, PEOPLE, readSession, signInEnabled, signOut, startSignIn } from "./actas.js";
import { runAgent } from "./agent.js";
import { callTool } from "./dome.js";

const app = new Hono();

app.get("/api/health", (c) => c.json({ ok: true }));

app.get("/api/config", async (c) => {
  const session = await readSession(c);
  return c.json({
    signInEnabled: signInEnabled(),
    people: PEOPLE,
    me: session && { sub: session.sub, name: session.name, groups: session.groups },
    pool: process.env.DOME_POOL || "employee-summary",
  });
});

app.get("/api/auth/sign-in", startSignIn);
app.get("/api/auth/callback", finishSignIn);
app.get("/api/auth/sign-out", signOut);

/** The caller's token comes from their sign-in cookie, never from the request body. */
async function resolveActAs(c: Context) {
  if (!signInEnabled()) return { ok: true as const, token: null };
  const session = await readSession(c);
  return session
    ? { ok: true as const, token: session.token }
    : { ok: false as const, error: "Sign in first. Your session may have expired." };
}

app.post("/api/tool", async (c) => {
  const body = await c.req.json<{
    name?: string;
    arguments?: Record<string, unknown>;
  }>();
  if (typeof body.name !== "string" || !body.name) {
    return c.json({ status: "error", message: "name is required" }, 400);
  }

  const actAs = await resolveActAs(c);
  if (!actAs.ok) {
    return c.json({ status: "error", message: actAs.error }, 401);
  }

  const trace = await callTool(body.name, body.arguments ?? {}, actAs.token);
  return c.json(trace);
});

app.post("/api/chat", async (c) => {
  const body = await c.req.json<{
    prompt?: string;
    messages?: { role: string; content: string }[];
    pool?: string;
  }>();

  const actAs = await resolveActAs(c);
  if (!actAs.ok) {
    return c.json(
      {
        reply: actAs.error,
        steps: [],
        outcome: { status: "error", message: actAs.error },
      },
      401,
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
      actAs: actAs.token,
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
