#!/usr/bin/env node
// 一鍵本機環境：建立 .dev.vars（隨機 API_KEY）並套用本機 D1 migrations。
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";

const devVars = new URL("../.dev.vars", import.meta.url);
if (existsSync(devVars)) {
  console.log("• .dev.vars 已存在，保留不動");
} else {
  const key = randomBytes(24).toString("base64url");
  writeFileSync(devVars, `API_KEY=${key}\n`, { mode: 0o600 });
  console.log(`• 已建立 .dev.vars，本機 API_KEY：${key}`);
}

console.log("• 套用本機 D1 migrations…");
execSync("npx wrangler d1 migrations apply fitness-training --local", { stdio: "inherit" });
console.log("\n✓ 完成。執行 `npm run dev` 後連到 http://localhost:8787/mcp");
