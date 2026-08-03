# demo-incident-desk

Reference app for the Dome Get Started tutorials. A small Vite + React desk calls governed tools through a Hono proxy so the agent token never reaches the browser.

Later tutorials build on this repo. Check out a tag to land on a known chapter:

| Tag | Tutorial |
| --- | --- |
| `tutorial/build-a-governed-app` | Three actions: allow, redact, deny |

## Prerequisites

- Node.js 18+
- A sandbox from [Govern your first agent](https://docs.domesystems.ai/tutorials/get-started/govern-your-first-agent) (`sandbox-first-agent`), with `it-assistant`, `demo-corp`, and the Default Virtual Gateway still in place

## Setup

```bash
git clone https://github.com/dome-systems/demo-incident-desk.git
cd demo-incident-desk
git checkout tutorial/build-a-governed-app
npm install
cp .env.example .env
```

Fill `.env`:

```bash
dome agents create-key it-assistant --name service
dome context current
dome virtual-gateways list
```

`DOME_GATEWAY_URL` must include `/vg/<id>` and must **not** include `/mcp`.

## Run

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Click each button in order:

| Action | Expected |
| --- | --- |
| List open incidents | Allowed — three demo incidents |
| Who owns the first incident? | Allowed · redacted — `"email": "[REDACTED]"` |
| What is Alice's salary? | Denied — a rule reason, not an empty payload |

The browser talks only to `/api/tool`. The proxy holds `DOME_TOKEN` and posts JSON-RPC to the gateway.

## Layout

```
src/           Vite React UI
server/        Hono proxy (`/api/tool` → gateway `/mcp`)
.env.example   Required env vars
```
