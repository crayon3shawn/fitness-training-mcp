# Fitness Training MCP App

[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-red.svg)](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE) [![CI](https://github.com/crayon3shawn/fitness-training-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/crayon3shawn/fitness-training-mcp/actions/workflows/ci.yml) [![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020.svg?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/) [![Tests: 138 passing](https://img.shields.io/badge/Tests-138%20passing-brightgreen.svg)](#highlights)

A remote **Model Context Protocol (MCP) server** for personal fitness tracking, running on **Cloudflare Workers + D1**. Connect it to any MCP client (Grok, Claude, MCP Inspector, …) and log workouts, meals, Evolt 360 body-composition scans and fitness goals in plain conversation. It answers with an **interactive dashboard card** (MCP Apps `ui://` resource).

![Fitness Training MCP Demo](docs/demo.png)

## Highlights

- **18 MCP tools** covering workouts, diet, Evolt 360 scans, fitness goals and user settings
- **Interactive dashboard card** (`ui://fitness-dashboard`): self-contained HTML with pure-SVG charts and no external CDN
- **Modular cards**: `get_fitness_dashboard` takes `view` / `sections`, so the model renders only the card that fits the question (nutrition, workouts, goals or Evolt) instead of the whole dashboard every time
- **Per-user IANA timezone**: "today", missed-meal reminders and week ranges follow the user's own timezone, stored in D1
- **Stateless Streamable HTTP** transport with Bearer-token auth (constant-time compare, fails closed)
- **Tested**: Vitest suite runs against the real SQL migrations through `node:sqlite`

> The dashboard card UI is in English. Tool names, schemas and structured output are in English; some conversational tool messages are still in Traditional Chinese.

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

`sections` overrides `view`. The server queries only the tables the chosen sections need. Clients without MCP Apps support can pass `embed_html: true` to receive the full HTML inline.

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
                                    ├─ src/auth.ts         Bearer token auth
                                    ├─ src/mcp/server.ts   JSON-RPC: initialize / tools / resources
                                    ├─ src/tools/          tool definitions (zod → JSON Schema)
                                    ├─ src/domain/         pure logic: dates, nutrition, Evolt, workouts, goals
                                    ├─ src/db/repo.ts      D1 queries
                                    └─ src/ui/             ui://fitness-dashboard HTML card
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
cp .dev.vars.example .dev.vars          # set API_KEY (file is git-ignored)
npx wrangler d1 migrations apply fitness-training --local
npm run dev                             # http://localhost:8787
```

```bash
curl -s http://localhost:8787/mcp \
  -H "Authorization: Bearer change-me-local-dev-key" \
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
npm run deploy
```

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
