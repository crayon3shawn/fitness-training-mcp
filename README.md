# 健身訓練 MCP App (`fitness-training-mcp`)

部署於 **Cloudflare Workers + D1** 的個人健身與飲食追蹤 MCP App。

- 遠端 **Streamable HTTP** MCP 端點：`POST /mcp`，以 `Authorization: Bearer <API_KEY>` 驗證
- **MCP App 互動卡片**：`ui://fitness-dashboard`（自包含 HTML、深色高對比、台灣繁體中文、純 SVG 圖表，不依賴任何外部 CDN）
- 健康檢查：`GET /health`（不需驗證）
- 「今天」以 `Asia/Taipei` 判斷（可由 `TIMEZONE` 變數調整）

---

## 功能總覽

### MCP Tools（16 個）

| 類別 | 工具 | 說明 |
|---|---|---|
| 飲食 | `log_meal` | 記錄一個品項（餐別：`breakfast`/`lunch`/`dinner`/`snack`/`supplement`），回傳當日累計進度 |
| | `list_diet_logs` | 依日期分組列出紀錄與每日加總（`date` 單日或 `start_date`/`end_date`，預設最近 7 天） |
| | `delete_diet_log` | 依 id 刪除 |
| | `get_daily_nutrition_summary` | 當日熱量／三大營養素達標進度、各餐明細、缺餐提醒、肌酸／補充品是否已記錄 |
| | `update_nutrition_targets` | 更新目標（可部分更新），自 `effective_date` 起生效，保留歷史 |
| Evolt | `log_evolt_scan` | 記錄 Evolt 360 量測，回傳與前次／首筆的變化 |
| | `list_evolt_scans` | 由新到舊列出，附與前次／首筆變化及整體趨勢解讀 |
| | `delete_evolt_scan` | 依 id 刪除 |
| 訓練 | `log_workout` | 記錄訓練（分類、時長、RPE 1-10），回傳本週打卡 |
| | `list_workouts` | 列出訓練與統計（次數、總時長、平均 RPE、各分類次數），預設最近 28 天 |
| | `delete_workout` | 依 id 刪除 |
| 目標 | `create_fitness_goal` | 新增健身目標（分類 `body_comp`/`strength`/`habit`/`nutrition`/`other`，方向 `increase`/`decrease`/`reach`）；綁定 Evolt 指標時自動帶入起始值與單位 |
| | `list_fitness_goals` | 依 `status`、`category` 篩選，自動計算 `progress_pct`、差距與剩餘天數；綁定 Evolt 指標者以最新量測為目前值並標示來源 |
| | `update_fitness_goal` | 部分更新進度、目標值、狀態、目標日期、備註等（可傳 `null` 清除欄位） |
| | `delete_fitness_goal` | 依 id 刪除 |
| 總覽 | `get_fitness_dashboard` | 回傳互動卡片 `ui://fitness-dashboard` + 文字摘要 |

所有工具都會回傳：
- `content[0].text`：給 LLM / 使用者閱讀的繁中摘要（含紀錄 id，方便後續刪除）
- `structuredContent`：結構化資料
- 參數錯誤或找不到資料時回傳 `isError: true` 與中文錯誤訊息（而非 JSON-RPC 錯誤），讓模型能自行修正重試

### 業務規則

- **達標判斷**：達成率 90%～110% 為「達標 ✅」，低於 90% 為「未達 ⬜」，超過 110% 為「超標 ⚠️」。
- **缺餐提醒**：今天只提醒已過提醒時間的正餐（早餐 10 點、午餐 14 點、晚餐 20 點後），過去日期提醒所有缺少的正餐。
- **肌酸偵測**：任何品項名稱含「肌酸」或 `creatine`（不分大小寫）即視為已記錄。
- **營養目標歷史**：查詢某日時使用 `effective_date <= 該日` 的最新目標，因此改目標不會改寫過去的達標結果。
- **健身目標進度**（`progress_pct`，0～100，四捨五入到 0.1）：
  - 有 `start_value`：`increase`／`decrease` 為 (目前 − 起始) ÷ (目標 − 起始)，往反方向為 0%、超越目標為 100%；`reach` 為 1 − |目標 − 目前| ÷ |目標 − 起始|（超過目標也會扣分）。
  - 沒有 `start_value`：`increase` 為 目前 ÷ 目標、`decrease` 為 目標 ÷ 目前、`reach` 為 較小值 ÷ 較大值。
  - 缺少目前值或目標值時為 `null`；`target_met` 依方向判斷是否已達標（達標不會自動改狀態，需以 `update_fitness_goal` 標記 `achieved`）。
- **目標與 Evolt 連動**：`metric_key` 為 `weight_kg`／`body_fat_pct`／`skeletal_muscle_kg`／`lean_body_mass_kg` 時，目前值取「最新一筆有該數值」的 Evolt 量測（`current_source: "evolt"`，附 `evolt_scan`），優先於手動 `current_value`；沒有量測時退回 `current_value`（`current_source: "manual"`）。
- **Evolt 趨勢**：每筆附 `change_from_previous`（前一筆）與 `change_from_first`（全部紀錄的第一筆），指標包含體重、體脂率、骨骼肌、去脂體重、體脂肪量（體重 × 體脂率）。

### MCP App 卡片

`get_fitness_dashboard` 的 tool 定義帶有 `_meta.ui.resourceUri = "ui://fitness-dashboard"`，支援 MCP Apps 的 host 會透過 `resources/read` 取得 HTML（`text/html;profile=mcp-app`），
卡片以 `ui/initialize` 握手後接收 `ui/notifications/tool-result` 的 `structuredContent` 繪製：

- 今日熱量大字 + 四條營養素進度條（超標以紅色 + 「⚠ 超標」文字標示）
- 提醒：肌酸、缺餐、估算筆數
- 今日餐點明細（依餐別）
- 本週（週一～週日）訓練打卡
- 健身目標：進行中目標的進度條、目前值／目標值（標示 Evolt 來源）、分類標籤與目標日期（過期以紅字標示）
- Evolt 體重／體脂率／骨骼肌三張 SVG 趨勢圖（滑鼠／觸控可看每點數值），附數據表

不支援 MCP Apps 的 client 可呼叫 `get_fitness_dashboard` 並帶 `embed_html: true`，結果會額外附上已內嵌資料的完整 HTML（`type: "resource"`）。

---

## 專案結構

```
migrations/0001_init.sql   D1 資料表（nutrition_targets / diet_logs / evolt_scans / workout_logs / fitness_goals）
src/index.ts               Worker 入口：路由、CORS、/health、/mcp
src/auth.ts                Bearer Token 驗證（常數時間比較、未設定 API_KEY 時 fail closed）
src/mcp/server.ts          MCP JSON-RPC：initialize / tools / resources
src/tools/                 各工具定義（zod schema → JSON Schema）
src/domain/                純函式：日期、營養加總與進度、Evolt 趨勢、訓練統計、健身目標進度
src/db/repo.ts             D1 查詢封裝
src/ui/dashboard-html.ts   ui://fitness-dashboard 卡片 HTML
test/                      Vitest 測試（以 node:sqlite 模擬 D1，並套用真實 migration）
```

---

## 本機開發與測試

需求：Node.js 22.13 以上（測試使用 Node 內建的 `node:sqlite`）。

```bash
npm install

# 型別檢查 + 單元測試
npm run check
# 或分開執行
npm run typecheck
npm test
```

### 以 wrangler 在本機執行 Worker

```bash
# 1. 設定本機用的 API Key（.dev.vars 已被 .gitignore 排除，不會提交）
cp .dev.vars.example .dev.vars
#    然後編輯 .dev.vars，改成你自己的值

# 2. 在本機 D1 套用 migration
npx wrangler d1 migrations apply fitness-training --local

# 3. 啟動
npm run dev    # http://localhost:8787
```

### 用 curl 手動測試

```bash
export KEY=change-me-local-dev-key   # 與 .dev.vars 相同
export URL=http://localhost:8787/mcp

curl -s http://localhost:8787/health

curl -s $URL -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

curl -s $URL -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"log_meal","arguments":{"meal_type":"lunch","item":"雞胸便當","kcal":650,"protein_g":45,"carbs_g":80,"fat_g":15}}}'

curl -s $URL -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_daily_nutrition_summary","arguments":{}}}'
```

也可以用 [MCP Inspector](https://github.com/modelcontextprotocol/inspector)：`npx @modelcontextprotocol/inspector`，Transport 選 Streamable HTTP，URL 填 `http://localhost:8787/mcp`，並在 Header 加上 `Authorization: Bearer <KEY>`。

---

## 部署到 Cloudflare

```bash
# 0. 登入
npx wrangler login

# 1. 建立 D1 資料庫，並把輸出的 database_id 填入 wrangler.toml 的 [[d1_databases]]
npx wrangler d1 create fitness-training

# 2. 在遠端 D1 套用 migration
npx wrangler d1 migrations apply fitness-training --remote

# 3. 設定 API Key（互動式輸入，不會寫入任何檔案）
#    建議使用夠長的隨機字串，例如：openssl rand -base64 32
npx wrangler secret put API_KEY

# 4. 部署
npm run deploy
```

部署後：

```bash
curl https://fitness-training-mcp.<your-subdomain>.workers.dev/health
```

### 接到 MCP client（例如 Grok Bot）

- Server URL：`https://fitness-training-mcp.<your-subdomain>.workers.dev/mcp`
- Transport：Streamable HTTP
- Header：`Authorization: Bearer <API_KEY>`

### 之後新增資料表欄位

新增 `migrations/0002_xxx.sql`，再執行 `wrangler d1 migrations apply fitness-training --local`／`--remote`。

---

## 協定實作說明

- 無狀態 Streamable HTTP：每個 `POST /mcp` 獨立處理，以 `application/json` 回應；不發 `Mcp-Session-Id`，`GET /mcp` 回 `405`（不提供 server → client SSE 串流）。
- 支援協定版本：`2025-11-25`、`2025-06-18`、`2025-03-26`、`2024-11-05`；client 要求不支援的版本時回傳最新版本。
- notification（無 `id`）回 `202 Accepted`；支援 JSON-RPC 批次請求。
- 帶有不支援的 `MCP-Protocol-Version` 標頭時回 `400`。
