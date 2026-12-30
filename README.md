# Fitness Training MCP App

[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-red.svg)](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE) [![CI](https://github.com/crayon3shawn/fitness-training-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/crayon3shawn/fitness-training-mcp/actions/workflows/ci.yml) [![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020.svg?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/) [![Tests: 141 passing](https://img.shields.io/badge/Tests-141%20passing-brightgreen.svg)](#highlights)

A remote **Model Context Protocol (MCP) server** for personal fitness tracking, running on **Cloudflare Workers + D1**. Connect it to any MCP client (Grok, Claude, MCP Inspector, …) and log workouts, meals, Evolt 360 body-composition scans and fitness goals in plain conversation. It answers with an **interactive dashboard card** (MCP Apps `ui://` resource).

![Fitness Training MCP Demo](docs/demo.png)

## Highlights

- **18 MCP tools** covering workouts, diet, Evolt 360 scans, fitness goals and user settings
- **Interactive dashboard card** (`ui://fitness-dashboard`): self-contained HTML with pure-SVG charts and no external CDN
- **Modular cards**: `get_fitness_dashboard` takes `view` / `sections`, so the model renders only the card that fits the question (nutrition, workouts, goals or Evolt) instead of the whole dashboard every time
- **Per-user IANA timezone**: "today", missed-meal reminders and week ranges follow the user's own timezone, stored in D1
- **Stateless Streamable HTTP** transport with Bearer-token auth (constant-time compare, fails closed), 64 KB body cap and 20-message batch limit
- **Tested**: Vitest suite runs against the real SQL migrations through `node:sqlite`

> The dashboard card UI is in English. Tool names, schemas and structured output are in English; some conversational tool messages are still in Traditional Chinese.

## Connect to Grok

The server speaks Streamable HTTP, which the xAI API supports as a **remote MCP tool** on the Responses endpoint. Grok discovers all 18 tools, calls them server-side and answers in plain language.

```bash
curl https://api.grok.com/v1/responses \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $XAI_API_KEY" \
  -d '{
    "model": "grok-4.7",
    "input": "I just had a chicken breast bento, about 650 kcal and 45 g protein. Log it and show my nutrition card.",
    "tools": [{
      "type": "mcp",
      "server_url": "https://fitness-training-mcp.<your-subdomain>.workers.dev/mcp",
      "server_label": "fitness",
      "authorization": "<API_KEY>"
    }]
  }'
```

With the xAI Python SDK:

```python
from xai_sdk import Client
from xai_sdk.chat import user
from xai_sdk.tools import mcp

client = Client()  # reads XAI_API_KEY
chat = client.chat.create(
    model="grok-4.7",
    tools=[mcp(
        server_url="https://fitness-training-mcp.<your-subdomain>.workers.dev/mcp",
        server_label="fitness",
        authorization="<API_KEY>",
    )],
)
chat.append(user("How is my protein intake this week compared to my target?"))
print(chat.sample().content)
```

Tips:

- Restrict Grok to read-only tools with `allowed_tools` (for example `["list_workouts", "get_fitness_dashboard"]`) when you share a demo.
- `authorization` is sent as the `Authorization` header to this server, so use the same value you stored with `wrangler secret put API_KEY`.

<!-- TODO: add docs/grok-demo.gif — a real Grok session logging a meal and rendering the card -->

## Tools

| Area | Tools |
|---|---|
| Diet | `log_meal`, `list_diet_logs`, `delete_diet_log`, `get_daily_nutrition_summary`, `update_nutrition_targets` |
| Evolt 360 | `log_evolt_scan`, `list_evolt_scans`, `delete_evolt_scan` |
| Workouts | `log_workout`, `list_workouts`, `delete_workout` |
| Goals | `create_fitness_goal`, `list_fitness_goals`, `update_fitness_goal`, `delete_fitness_goal` |
| Dashboard | `get_fitness_dashboard` |
| Settings | `get_user_settings`, `set_user_settings` |

Every tool returns a human-readable `content[0].text` summary and a machine-readable `structuredContent` object. Validation errors come back as `isError: true` tool results rather than JSON-RPC errors, so the model can correct its arguments and retry.

Notable behaviour:

- **Nutrition targets keep their history.** Targets carry an `effective_date`, so changing them never rewrites past results. A day counts as on target at 90–110% of the goal.
- **Evolt trends.** Each scan includes its change from the previous scan and from the first scan (weight, body-fat %, skeletal muscle, lean mass, fat mass).
- **Goals linked to Evolt.** A goal whose `metric_key` is `weight_kg`, `body_fat_pct`, `skeletal_muscle_kg` or `lean_body_mass_kg` takes its current value from the latest scan. Progress is computed for `increase`, `decrease` and `reach` goals.

### Dashboard views

```jsonc
{ "name": "get_fitness_dashboard", "arguments": { "view": "nutrition" } }        // nutrition | workouts | goals | evolt | all
{ "name": "get_fitness_dashboard", "arguments": { "sections": ["nutrition", "goals"] } }
{ "name": "get_fitness_dashboard", "arguments": { "view": "nutrition", "timezone": "Australia/Sydney" } }
```

`sections` overrides `view`. The server queries only the tables the chosen sections need, and the text summary covers only those sections. Clients without MCP Apps support can pass `embed_html: true` to receive the card HTML inline.

The in-chat card (`ui://fitness-dashboard`) is a short summary. It shows at most three numbers (sessions this week against a target of 4, today's calories, and latest weight or the top goal), up to four "next up" lines, and an **Open full view** link to `/dashboard`. Charts, history and filters are only on the web dashboard.

### Web dashboard (`/dashboard`)

The Worker also serves a full, read-only dashboard at `https://<worker>.workers.dev/dashboard`. It shows:

- full training history, filterable by split and date
- weekly sessions and minutes for the last 26 weeks
- progress by split (session count and RPE over time)
- body metrics (weight, body-fat %, skeletal muscle) charts and a table of every scan
- all goals, filterable by status
- 14 days of calories

The page loads its data from `GET /dashboard/api/summary` and has no write actions.

**Auth.** `/dashboard` and `/dashboard/*` are protected by Cloudflare Access. The Worker also verifies the `Cf-Access-Jwt-Assertion` JWT itself: RS256, signed by a key from `https://<ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs`, with `aud` equal to `ACCESS_AUD` and an `exp` that has not passed. It fails closed. If either variable is unset, or the token is missing or invalid, the Worker returns `403`. `/mcp` still uses the API key and is not affected.

Setup:

1. Zero Trust dashboard → **Access → Applications → Add an application → Self-hosted**.
2. Application domain: `fitness-training-mcp.<your-subdomain>.workers.dev`, path `dashboard` (Access also covers every path under it, including `/dashboard/api/*`). Do not cover `/mcp` or `/health`.
3. Add an Allow policy, for example *Emails* → your address.
4. Copy the application's **Application Audience (AUD) tag**. Your team domain is shown under **Settings → Custom pages** (`<team>.cloudflareaccess.com`).
5. Set both values on the Worker (they are not secret, but keeping them out of git is fine too):

   ```bash
   npx wrangler secret put ACCESS_TEAM_DOMAIN   # e.g. myteam.cloudflareaccess.com
   npx wrangler secret put ACCESS_AUD           # the AUD tag from step 4
   ```

   Alternatively add them under `[vars]` in `wrangler.toml`.

### Shared look

`src/ui/ui-theme.ts` holds the visual tokens shared with sub-tracker-mcp and milestones-mcp: frosted-glass surfaces over a soft gradient, light and dark themes via `prefers-color-scheme`, the system font stack and a 4 px spacing scale. Where `backdrop-filter` is unsupported, or the user has `prefers-reduced-transparency` set, surfaces fall back to solid colours so text contrast stays at WCAG AA. Copy the file as-is between repos.

### Timezone resolution

1. The `timezone` argument on a single tool call (applies to that call only)
2. `user_settings.timezone` in D1 (set with `set_user_settings`)
3. The `TIMEZONE` variable in `wrangler.toml`
4. The built-in default (`Australia/Brisbane`)

Only valid IANA names are accepted. Offsets such as `+10:00` are rejected.

## Architecture

```
MCP client ──POST /mcp (Bearer)──▶ Cloudflare Worker ──▶ D1 (SQLite)
                                    │
                                    ├─ src/index.ts        routing, CORS, /health, /mcp
                                    ├─ src/auth.ts         Bearer token auth (/mcp)
                                    ├─ src/access.ts       Cloudflare Access JWT check (/dashboard)
                                    ├─ src/web/            read-only /dashboard page + /dashboard/api/summary
                                    ├─ src/mcp/server.ts   JSON-RPC: initialize / tools / resources
                                    ├─ src/tools/          tool definitions (zod → JSON Schema)
                                    ├─ src/domain/         pure logic: dates, nutrition, Evolt, workouts, goals
                                    ├─ src/db/repo.ts      D1 queries
                                    └─ src/ui/             slim ui://fitness-dashboard card + ui-theme
migrations/   D1 schema (nutrition_targets, diet_logs, evolt_scans, workout_logs, fitness_goals, user_settings)
test/         Vitest (D1 emulated with node:sqlite + real migrations)
```

Protocol notes: stateless Streamable HTTP (JSON responses, no `Mcp-Session-Id`, `GET /mcp` → 405), JSON-RPC batching, and protocol versions `2025-11-25`, `2025-06-18`, `2025-03-26` and `2024-11-05`.

## Quick start

Requires Node.js ≥ 22.13.

```bash
npm install
npm run check          # typecheck + tests
```

### Run locally

```bash
npm run setup        # creates .dev.vars with a random API_KEY and applies local D1 migrations
npm run dev          # http://localhost:8787
```

`npm run setup` prints the generated key; use it as the Bearer token below.

```bash
curl -s http://localhost:8787/mcp \
  -H "Authorization: Bearer <API_KEY from .dev.vars>" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

You can also use [MCP Inspector](https://github.com/modelcontextprotocol/inspector) (`npx @modelcontextprotocol/inspector`) with the Streamable HTTP transport.

### Deploy to Cloudflare

```bash
npx wrangler login
npx wrangler d1 create fitness-training         # paste the database_id into wrangler.toml
npx wrangler d1 migrations apply fitness-training --remote
npx wrangler secret put API_KEY                 # e.g. openssl rand -base64 32
npm run deploy                                  # runs a preflight check first
```

`npm run deploy` refuses to run while `database_id` in `wrangler.toml` is still the `<YOUR_D1_DATABASE_ID>` placeholder.

Then point your MCP client at:

- **URL:** `https://fitness-training-mcp.<your-subdomain>.workers.dev/mcp`
- **Transport:** Streamable HTTP
- **Header:** `Authorization: Bearer <API_KEY>`

Health check: `GET /health` (no auth required).

### Nutrition targets

The initial migration seeds one `nutrition_targets` row (2600 kcal / 150 g protein / 347 g carbs / 67 g fat). **This is only an example target**, not a recommendation: set your own with the `update_nutrition_targets` tool (for example, "set my targets to 2200 kcal, 140 g protein, 240 g carbs, 70 g fat"). If no target row exists at all, the server falls back to neutral defaults of 2000 kcal / 120 g protein / 250 g carbs / 65 g fat.

To change the schema later, add `migrations/000N_*.sql` and run `wrangler d1 migrations apply`.

## License

Licensed under [MITNC-1.1 (MIT + No Capture)](LICENSE), a source-available license
(not OSI-approved open source). See the [official MITNC-1.1 text](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE).
