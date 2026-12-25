-- 健身訓練 MCP App：初始資料表
-- 日期一律以 YYYY-MM-DD 字串儲存（以 TIMEZONE 設定的當地日期為準），
-- created_at 為 UTC ISO-8601 時間戳。

-- 每日熱量與三大營養素目標。
-- 以 effective_date 表示「自該日起生效」，查詢某日目標時取 effective_date <= 該日的最新一筆，
-- 因此更新目標不會改寫歷史日期的達標判斷。
CREATE TABLE IF NOT EXISTS nutrition_targets (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  effective_date TEXT    NOT NULL UNIQUE
                 CHECK (effective_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  kcal           REAL    NOT NULL CHECK (kcal > 0),
  protein_g      REAL    NOT NULL CHECK (protein_g >= 0),
  carbs_g        REAL    NOT NULL CHECK (carbs_g >= 0),
  fat_g          REAL    NOT NULL CHECK (fat_g >= 0),
  notes          TEXT,
  created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 預設目標：2600 kcal／蛋白質 150g／碳水 347g／脂肪 67g（自 2000-01-01 起生效，等同全期預設）
INSERT OR IGNORE INTO nutrition_targets (effective_date, kcal, protein_g, carbs_g, fat_g, notes)
VALUES ('2000-01-01', 2600, 150, 347, 67, '預設目標');

-- 飲食紀錄
CREATE TABLE IF NOT EXISTS diet_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  log_date     TEXT    NOT NULL
               CHECK (log_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  meal_type    TEXT    NOT NULL
               CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack', 'supplement')),
  item         TEXT    NOT NULL CHECK (length(item) > 0),
  kcal         REAL    NOT NULL DEFAULT 0 CHECK (kcal >= 0),
  carbs_g      REAL    NOT NULL DEFAULT 0 CHECK (carbs_g >= 0),
  protein_g    REAL    NOT NULL DEFAULT 0 CHECK (protein_g >= 0),
  fat_g        REAL    NOT NULL DEFAULT 0 CHECK (fat_g >= 0),
  is_estimated INTEGER NOT NULL DEFAULT 0 CHECK (is_estimated IN (0, 1)),
  notes        TEXT,
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_diet_logs_date ON diet_logs (log_date, meal_type);

-- Evolt 360 身體組成量測
CREATE TABLE IF NOT EXISTS evolt_scans (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_date          TEXT    NOT NULL
                     CHECK (scan_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  weight_kg          REAL    NOT NULL CHECK (weight_kg > 0),
  body_fat_pct       REAL    CHECK (body_fat_pct IS NULL OR (body_fat_pct >= 0 AND body_fat_pct <= 100)),
  skeletal_muscle_kg REAL    CHECK (skeletal_muscle_kg IS NULL OR skeletal_muscle_kg > 0),
  lean_body_mass_kg  REAL    CHECK (lean_body_mass_kg IS NULL OR lean_body_mass_kg > 0),
  bmr_kcal           REAL    CHECK (bmr_kcal IS NULL OR bmr_kcal > 0),
  tee_kcal           REAL    CHECK (tee_kcal IS NULL OR tee_kcal > 0),
  notes              TEXT,
  created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_evolt_scans_date ON evolt_scans (scan_date);

-- 輕量訓練紀錄（不含逐組重量）
CREATE TABLE IF NOT EXISTS workout_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  workout_date TEXT    NOT NULL
               CHECK (workout_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  split_name   TEXT    NOT NULL CHECK (length(split_name) > 0),
  duration_min INTEGER CHECK (duration_min IS NULL OR duration_min > 0),
  rpe          REAL    CHECK (rpe IS NULL OR (rpe >= 1 AND rpe <= 10)),
  notes        TEXT,
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_workout_logs_date ON workout_logs (workout_date);

-- 健身目標
-- metric_key 為選填的指標代碼；若為 weight_kg / body_fat_pct / skeletal_muscle_kg / lean_body_mass_kg，
-- 查詢時會以最新一筆有該數值的 evolt_scans 作為目前數值（優先於 current_value）。
CREATE TABLE IF NOT EXISTS fitness_goals (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT    NOT NULL CHECK (length(title) > 0),
  category      TEXT    NOT NULL DEFAULT 'other'
                CHECK (category IN ('body_comp', 'strength', 'habit', 'nutrition', 'other')),
  metric_key    TEXT    CHECK (metric_key IS NULL OR length(metric_key) > 0),
  start_value   REAL,
  current_value REAL,
  target_value  REAL,
  unit          TEXT,
  direction     TEXT    NOT NULL DEFAULT 'reach'
                CHECK (direction IN ('increase', 'decrease', 'reach')),
  target_date   TEXT    CHECK (target_date IS NULL
                  OR target_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  status        TEXT    NOT NULL DEFAULT 'active'
                CHECK (status IN ('active', 'achieved', 'paused', 'dropped')),
  notes         TEXT,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_fitness_goals_status ON fitness_goals (status, category);
