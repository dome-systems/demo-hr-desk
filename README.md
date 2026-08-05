# demo-hr-desk

Reference HR desk for the Dome Get Started tutorials. A Vite + React app with two tabs:

- **Chat** (default) — agent loop against the `employee-summary` pool; model may call MCP tools through Dome
- **Tools** — three direct governed tool actions (allow / redact / deny)

When `DOME_ACTAS_SECRET` is set, an **Act as** persona picker (Eva / Alice / Carol) appears. Point `.env` at **`delegated-hr`** (delegated identity + required act-as). Earlier chapters use standing **`hr-assistant`** with no act-as header. The **proxy** signs `X-Dome-Act-As` on every gateway call. The browser never sees the agent token or the signing secret, and must never call the Virtual Gateway directly.

A Hono proxy keeps the agent token (and act-as secret) off the browser.

Later tutorials build on this repo. Check out a tag to land on a known chapter:

| Tag | Tutorial |
| --- | --- |
| `tutorial/call-a-model-through-a-pool` | Pool + curl (docs); desk Chat needs this pool |
| `tutorial/build-a-governed-app` | **Chat** agent loop + **Tools** allow / redact / deny |
| `tutorial/act-as-each-user` | `delegated-hr` + Act as Eva / Alice / Carol |

## Prerequisites

- Node.js 18+
- A sandbox from [Govern your first agent](https://docs.domesystems.ai/tutorials/get-started/govern-your-first-agent) (`sandbox-get-started`), with `hr-assistant`, `demo-hr`, and the Default Virtual Gateway still in place
- For chat: the `employee-summary` pool and `llm:invoke` rule from [Call a model through a pool](https://docs.domesystems.ai/tutorials/get-started/call-a-model-through-a-pool)
- For act-as: the `delegated-hr` agent, rules, and `DOME_ACTAS_SECRET` from [Act as each user](https://docs.domesystems.ai/tutorials/get-started/act-as-each-user)

## Setup

```bash
git clone https://github.com/dome-systems/demo-hr-desk.git
cd demo-hr-desk
npm install
cp .env.example .env
```

Fill `.env`:

```bash
dome agents create-key hr-assistant --name service
dome context current
dome virtual-gateways list
```

`DOME_GATEWAY_URL` must include `/vg/<id>` and must **not** include `/mcp` or `/v1`. The proxy appends those itself.

For act-as, switch the token to `delegated-hr` and set `DOME_ACTAS_SECRET` to the HMAC secret from agent registration.

## Run

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

### Chat

Use **Try asking** or type freely. Click **View gateway call** to open the side sheet and confirm `"model": "employee-summary"`. Chat and tool history persist in `localStorage` across refresh.

| Prompt | Dome control |
| --- | --- |
| Who works here? | Tool `list_employees` — Cedar allow |
| Who is E001 and how do I reach them? | Tool `get_employee` — Filter redacts email (or act-as deny for Carol) |
| What is Alice's salary? | Tool `get_salary` — Cedar deny on `hr-assistant`; HR-only under act-as |
| Pull up the Acme Corp customer record. | Tool `get_customer` — Cedar deny |

### Tools

| Action | Expected (hr-assistant) | Expected (delegated-hr + act-as) |
| --- | --- | --- |
| List employees | Allowed | Allowed for Eva, Alice, and Carol |
| Who is E001? | Allowed · redacted | Eva (HR) and Alice (self) allowed · redacted; Carol denied |
| What is Alice's salary? | Denied | Eva allowed; Alice and Carol denied |

### Act as

With `DOME_ACTAS_SECRET` set, pick **Eva Martinez** (`hr` · E005), **Alice Johnson** (self · E001), or **Carol Williams** (`engineering` · E003). Open **View gateway call** and confirm `X-Dome-Act-As` on the request. The app does not branch on persona — only the signed header changes. Cedar compares `act_as.sub` to `employee_id` for self-lookup, and requires the `hr` group for salary.

## Layout

```
src/           Vite React UI (Chat + Tools + Act as)
  components/  Sheet (shadcn-style side panel for gateway traces)
  session.ts   localStorage persistence for chat + tools + persona
server/        Hono proxy
  actas.ts     HMAC act-as signing (X-Dome-Act-As)
  dome.ts      /api/tool  → gateway /mcp
  llm.ts       chat completions helper
  agent.ts     model ↔ tool loop
delegated-hr.cedar       Act-as tool rules
delegated-hr-llm.cedar   Pool invoke for delegated-hr
.env.example   Required env vars
```
