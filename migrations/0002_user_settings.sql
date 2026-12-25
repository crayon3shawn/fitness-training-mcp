-- 使用者設定（單一使用者 App，固定只有 id = 1 一列）
-- timezone：IANA 時區名稱（例如 Australia/Brisbane、Australia/Sydney、Asia/Taipei、UTC），
-- 決定「今天」、缺餐提醒時間與本週範圍。
-- 時區優先順序：單次工具呼叫的 timezone 參數 → 本表 timezone → wrangler.toml 的 env.TIMEZONE → 程式預設 Australia/Brisbane。
-- 刻意不預先插入資料列：尚未用 set_user_settings 設定時，會沿用 env.TIMEZONE。
CREATE TABLE IF NOT EXISTS user_settings (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  timezone   TEXT    NOT NULL DEFAULT 'Australia/Brisbane'
             CHECK (length(timezone) BETWEEN 1 AND 64),
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
