# demo-hr-desk

> **This app has moved.** The canonical version is now
> [examples/demo-hr-desk](https://github.com/dome-systems/examples/tree/main/demo-hr-desk),
> in the [Dome examples repo](https://github.com/dome-systems/examples), alongside the
> MCP servers it uses. Changes are made there, not here. This repo stays available so
> that existing clones and links keep working.

Reference HR desk for the Dome Get Started tutorials. A Vite + React app with two tabs:

- **Chat** (default) — agent loop against the `employee-summary` pool; model may call MCP tools through Dome
- **Tools** — three direct governed tool actions (allow / redact / deny)

When `OIDC_ISSUER` is set, the app asks people to sign in. Point `.env` at **`delegated-hr`**, which requires a signed-in person on every call. The server forwards that person's ID token as `X-Dome-Act-As`, and Dome checks it with the same provider. Earlier tutorials use **`hr-assistant`**, with nobody signed in.

A Hono server keeps the agent token off the browser.

Later tutorials build on this repo. `main` carries everything; check out a ref to land on a known tutorial:

| Ref | Tutorial |
| --- | --- |
| `tutorial/build-a-governed-app` (tag) | **Chat** agent loop + **Tools** allow / redact / deny |
| `main` | `delegated-hr`, with sign-in for Eva, Alice, and Carol |
| `tutorial/govern-per-end-user` (branch) | The older version, which signs people in with a shared secret (HMAC) |

## Prerequisites

- Node.js 18+
- A sandbox from [Govern your first agent](https://docs.domesystems.ai/tutorials/get-started/govern-your-first-agent) (`sandbox-get-started`), with `hr-assistant`, `demo-hr`, and the Default gateway still in place
- For chat: the `employee-summary` pool and `llm:invoke` rule from [Call a model through a pool](https://docs.domesystems.ai/tutorials/get-started/call-a-model-through-a-pool)
- For sign-in: the `delegated-hr` agent and rules from [Govern per end user](https://docs.domesystems.ai/tutorials/get-started/govern-per-end-user)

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
dome gateways list
```

`DOME_GATEWAY_URL` must include `/gateways/<id>` and must **not** include `/mcp` or `/v1`. The proxy appends those itself.

For sign-in, switch the token to `delegated-hr` and set `OIDC_ISSUER=https://examples.domesystems.ai/oidc`. That is a demo provider with invented people and no passwords. To use your own, also set `OIDC_CLIENT_ID` and `APP_URL`.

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

### Sign in

Choose **Eva Martinez** (`hr`, E005), **Alice Johnson** (E001), or **Carol Williams** (E003). Open **View gateway call** to see `X-Dome-Act-As` on the request. The app has no rule about who may see what. Dome compares the person's ID with `employee_id`, and requires the `hr` group for salaries.

## Layout

```
src/           Vite React UI (Chat + Tools + sign-in)
  components/  Sheet (shadcn-style side panel for gateway traces)
  session.ts   localStorage persistence for chat + tools, for one person at a time
server/        Hono proxy
  actas.ts     Sign-in with OpenID Connect, and who is asking
  dome.ts      /api/tool  → gateway /mcp
  llm.ts       chat completions helper
  agent.ts     model ↔ tool loop
delegated-hr.cedar       Act-as tool rules
delegated-hr-llm.cedar   Pool invoke for delegated-hr
.env.example   Required env vars
```
