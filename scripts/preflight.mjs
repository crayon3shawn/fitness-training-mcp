#!/usr/bin/env node
// 部署前檢查：避免帶著佔位符或缺少機密就執行 wrangler deploy。
// 用法：node scripts/preflight.mjs [--local]
import { existsSync, readFileSync } from "node:fs";

const local = process.argv.includes("--local");
const errors = [];

const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
const dbId = /^\s*database_id\s*=\s*"([^"]*)"/m.exec(toml)?.[1] ?? "";
if (!local && (!dbId || dbId.includes("<") || dbId.includes("YOUR_"))) {
  errors.push(
    'wrangler.toml 的 database_id 還是佔位符。\n' +
      "    執行 `npx wrangler d1 create fitness-training`，把輸出的 database_id 貼進 wrangler.toml。",
  );
}

if (local && !existsSync(new URL("../.dev.vars", import.meta.url))) {
  errors.push("找不到 .dev.vars。執行 `npm run setup` 或 `cp .dev.vars.example .dev.vars` 後設定 API_KEY。");
}

if (errors.length > 0) {
  console.error("✗ Preflight 未通過：\n");
  for (const e of errors) console.error(`  • ${e}\n`);
  if (!local) console.error("  另外別忘了：`npx wrangler secret put API_KEY`（例如 openssl rand -base64 32）。");
  process.exit(1);
}
console.log(`✓ Preflight 通過（${local ? "本機" : "部署"}）`);
