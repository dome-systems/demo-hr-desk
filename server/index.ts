import "dotenv/config";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { callTool } from "./dome.js";

const app = new Hono();

app.use("/api/*", cors());

app.get("/api/health", (c) => c.json({ ok: true }));

app.post("/api/tool", async (c) => {
  const body = await c.req.json<{
    name?: string;
    arguments?: Record<string, unknown>;
  }>();
  if (typeof body.name !== "string" || !body.name) {
    return c.json({ status: "error", message: "name is required" }, 400);
  }
  const outcome = await callTool(body.name, body.arguments ?? {});
  return c.json(outcome);
});

const port = Number(process.env.PORT ?? 3001);

serve({ fetch: app.fetch, port }, () => {
  console.log(`proxy listening on http://localhost:${port}`);
});
