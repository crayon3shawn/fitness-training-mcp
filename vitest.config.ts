import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // 測試以 Node 內建 node:sqlite 模擬 D1，關閉其 ExperimentalWarning 雜訊
    execArgv: ["--disable-warning=ExperimentalWarning"],
  },
});
