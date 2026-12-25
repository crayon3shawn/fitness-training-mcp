import {
  EVOLT_GOAL_METRICS,
  type EvoltReadings,
  type FitnessGoal,
  type GoalCategory,
  type GoalDirection,
  type GoalStatus,
} from "../domain/goals";
import type { DietLog, EvoltScan, MealType, NutritionTarget, WorkoutLog } from "../domain/types";

/** D1 不接受 undefined，統一轉成 null。 */
function n<T>(v: T | undefined): T | null {
  return v === undefined ? null : v;
}

type Row = Record<string, unknown>;

function toDietLog(r: Row): DietLog {
  return {
    id: Number(r.id),
    log_date: String(r.log_date),
    meal_type: r.meal_type as MealType,
    item: String(r.item),
    kcal: Number(r.kcal),
    carbs_g: Number(r.carbs_g),
    protein_g: Number(r.protein_g),
    fat_g: Number(r.fat_g),
    is_estimated: Number(r.is_estimated) === 1,
    notes: (r.notes as string | null) ?? null,
    created_at: String(r.created_at),
  };
}

function numOrNull(v: unknown): number | null {
  return v == null ? null : Number(v);
}

function toEvoltScan(r: Row): EvoltScan {
  return {
    id: Number(r.id),
    scan_date: String(r.scan_date),
    weight_kg: Number(r.weight_kg),
    body_fat_pct: numOrNull(r.body_fat_pct),
    skeletal_muscle_kg: numOrNull(r.skeletal_muscle_kg),
    lean_body_mass_kg: numOrNull(r.lean_body_mass_kg),
    bmr_kcal: numOrNull(r.bmr_kcal),
    tee_kcal: numOrNull(r.tee_kcal),
    notes: (r.notes as string | null) ?? null,
    created_at: String(r.created_at),
  };
}

function toWorkout(r: Row): WorkoutLog {
  return {
    id: Number(r.id),
    workout_date: String(r.workout_date),
    split_name: String(r.split_name),
    duration_min: numOrNull(r.duration_min),
    rpe: numOrNull(r.rpe),
    notes: (r.notes as string | null) ?? null,
    created_at: String(r.created_at),
  };
}

function toTarget(r: Row): NutritionTarget {
  return {
    id: Number(r.id),
    effective_date: String(r.effective_date),
    kcal: Number(r.kcal),
    protein_g: Number(r.protein_g),
    carbs_g: Number(r.carbs_g),
    fat_g: Number(r.fat_g),
    notes: (r.notes as string | null) ?? null,
    created_at: String(r.created_at),
  };
}

function toGoal(r: Row): FitnessGoal {
  return {
    id: Number(r.id),
    title: String(r.title),
    category: r.category as GoalCategory,
    metric_key: (r.metric_key as string | null) ?? null,
    start_value: numOrNull(r.start_value),
    current_value: numOrNull(r.current_value),
    target_value: numOrNull(r.target_value),
    unit: (r.unit as string | null) ?? null,
    direction: r.direction as GoalDirection,
    target_date: (r.target_date as string | null) ?? null,
    status: r.status as GoalStatus,
    notes: (r.notes as string | null) ?? null,
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  };
}

/** 若資料庫中完全沒有目標（例如 migration 的預設列被刪除）時使用的備援。 */
export const FALLBACK_TARGET: NutritionTarget = {
  id: 0,
  effective_date: "2000-01-01",
  kcal: 2600,
  protein_g: 150,
  carbs_g: 347,
  fat_g: 67,
  notes: "預設目標",
  created_at: "1970-01-01T00:00:00.000Z",
};

export interface DateRange {
  start_date?: string;
  end_date?: string;
}

function rangeWhere(column: string, range: DateRange, clauses: string[], params: unknown[]): void {
  if (range.start_date) {
    clauses.push(`${column} >= ?`);
    params.push(range.start_date);
  }
  if (range.end_date) {
    clauses.push(`${column} <= ?`);
    params.push(range.end_date);
  }
}

function whereSql(clauses: string[]): string {
  return clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
}

export interface NewDietLog {
  log_date: string;
  meal_type: MealType;
  item: string;
  kcal: number;
  carbs_g: number;
  protein_g: number;
  fat_g: number;
  is_estimated: boolean;
  notes?: string;
}

export interface NewEvoltScan {
  scan_date: string;
  weight_kg: number;
  body_fat_pct?: number;
  skeletal_muscle_kg?: number;
  lean_body_mass_kg?: number;
  bmr_kcal?: number;
  tee_kcal?: number;
  notes?: string;
}

export interface NewWorkout {
  workout_date: string;
  split_name: string;
  duration_min?: number;
  rpe?: number;
  notes?: string;
}

export interface NewTarget {
  effective_date: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  notes?: string;
}

export interface NewGoal {
  title: string;
  category: GoalCategory;
  metric_key?: string | null;
  start_value?: number | null;
  current_value?: number | null;
  target_value?: number | null;
  unit?: string | null;
  direction: GoalDirection;
  target_date?: string | null;
  status: GoalStatus;
  notes?: string | null;
}

/** 可更新的目標欄位；值為 null 代表清除該欄位，undefined 代表不變。 */
export type GoalPatch = Partial<Omit<NewGoal, "title" | "category" | "direction" | "status">> &
  Partial<Pick<NewGoal, "title" | "category" | "direction" | "status">>;

const GOAL_PATCH_COLUMNS = [
  "title",
  "category",
  "metric_key",
  "start_value",
  "current_value",
  "target_value",
  "unit",
  "direction",
  "target_date",
  "status",
  "notes",
] as const satisfies readonly (keyof GoalPatch)[];

/** D1 user_settings 的單一資料列。 */
export interface UserSettings {
  timezone: string;
  created_at: string;
  updated_at: string;
}

function toUserSettings(r: Row): UserSettings {
  return { timezone: String(r.timezone), created_at: String(r.created_at), updated_at: String(r.updated_at) };
}

/** 封裝所有 D1 查詢。 */
export class Repo {
  constructor(private readonly db: D1Database) {}

  // ---------- 營養目標 ----------

  async getTargetFor(date: string): Promise<NutritionTarget> {
    const row = await this.db
      .prepare("SELECT * FROM nutrition_targets WHERE effective_date <= ? ORDER BY effective_date DESC LIMIT 1")
      .bind(date)
      .first<Row>();
    if (row) return toTarget(row);
    // 若所有目標都在該日之後，退而使用最早的一筆
    const earliest = await this.db
      .prepare("SELECT * FROM nutrition_targets ORDER BY effective_date ASC LIMIT 1")
      .first<Row>();
    return earliest ? toTarget(earliest) : FALLBACK_TARGET;
  }

  /** 新增或覆寫某生效日的目標。 */
  async upsertTarget(t: NewTarget): Promise<NutritionTarget> {
    const row = await this.db
      .prepare(
        `INSERT INTO nutrition_targets (effective_date, kcal, protein_g, carbs_g, fat_g, notes)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(effective_date) DO UPDATE SET
           kcal = excluded.kcal, protein_g = excluded.protein_g, carbs_g = excluded.carbs_g,
           fat_g = excluded.fat_g, notes = excluded.notes,
           created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         RETURNING *`,
      )
      .bind(t.effective_date, t.kcal, t.protein_g, t.carbs_g, t.fat_g, n(t.notes))
      .first<Row>();
    if (!row) throw new Error("寫入營養目標失敗");
    return toTarget(row);
  }

  async listTargets(limit = 10): Promise<NutritionTarget[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM nutrition_targets ORDER BY effective_date DESC LIMIT ?")
      .bind(limit)
      .all<Row>();
    return results.map(toTarget);
  }

  // ---------- 飲食 ----------

  async insertDietLog(d: NewDietLog): Promise<DietLog> {
    const row = await this.db
      .prepare(
        `INSERT INTO diet_logs (log_date, meal_type, item, kcal, carbs_g, protein_g, fat_g, is_estimated, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(d.log_date, d.meal_type, d.item, d.kcal, d.carbs_g, d.protein_g, d.fat_g, d.is_estimated ? 1 : 0, n(d.notes))
      .first<Row>();
    if (!row) throw new Error("寫入飲食紀錄失敗");
    return toDietLog(row);
  }

  async listDietLogs(filter: DateRange & { meal_type?: MealType; limit?: number }): Promise<DietLog[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    rangeWhere("log_date", filter, clauses, params);
    if (filter.meal_type) {
      clauses.push("meal_type = ?");
      params.push(filter.meal_type);
    }
    const order = `ORDER BY log_date DESC,
      CASE meal_type WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 WHEN 'dinner' THEN 3 WHEN 'snack' THEN 4 ELSE 5 END,
      id ASC`;
    params.push(filter.limit ?? 200);
    const { results } = await this.db
      .prepare(`SELECT * FROM diet_logs${whereSql(clauses)} ${order} LIMIT ?`)
      .bind(...params)
      .all<Row>();
    return results.map(toDietLog);
  }

  async dietLogsOn(date: string): Promise<DietLog[]> {
    return this.listDietLogs({ start_date: date, end_date: date, limit: 500 });
  }

  async deleteDietLog(id: number): Promise<DietLog | null> {
    const row = await this.db.prepare("DELETE FROM diet_logs WHERE id = ? RETURNING *").bind(id).first<Row>();
    return row ? toDietLog(row) : null;
  }

  // ---------- Evolt ----------

  async insertEvoltScan(s: NewEvoltScan): Promise<EvoltScan> {
    const row = await this.db
      .prepare(
        `INSERT INTO evolt_scans (scan_date, weight_kg, body_fat_pct, skeletal_muscle_kg, lean_body_mass_kg, bmr_kcal, tee_kcal, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(
        s.scan_date,
        s.weight_kg,
        n(s.body_fat_pct),
        n(s.skeletal_muscle_kg),
        n(s.lean_body_mass_kg),
        n(s.bmr_kcal),
        n(s.tee_kcal),
        n(s.notes),
      )
      .first<Row>();
    if (!row) throw new Error("寫入 Evolt 量測失敗");
    return toEvoltScan(row);
  }

  /** 由新到舊列出量測。 */
  async listEvoltScans(filter: DateRange & { limit?: number }): Promise<EvoltScan[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    rangeWhere("scan_date", filter, clauses, params);
    params.push(filter.limit ?? 20);
    const { results } = await this.db
      .prepare(`SELECT * FROM evolt_scans${whereSql(clauses)} ORDER BY scan_date DESC, id DESC LIMIT ?`)
      .bind(...params)
      .all<Row>();
    return results.map(toEvoltScan);
  }

  async firstEvoltScan(): Promise<EvoltScan | null> {
    const row = await this.db
      .prepare("SELECT * FROM evolt_scans ORDER BY scan_date ASC, id ASC LIMIT 1")
      .first<Row>();
    return row ? toEvoltScan(row) : null;
  }

  /** 比指定量測更早的上一筆。 */
  async evoltScanBefore(scan: Pick<EvoltScan, "scan_date" | "id">): Promise<EvoltScan | null> {
    const row = await this.db
      .prepare(
        `SELECT * FROM evolt_scans
         WHERE scan_date < ?1 OR (scan_date = ?1 AND id < ?2)
         ORDER BY scan_date DESC, id DESC LIMIT 1`,
      )
      .bind(scan.scan_date, scan.id)
      .first<Row>();
    return row ? toEvoltScan(row) : null;
  }

  async deleteEvoltScan(id: number): Promise<EvoltScan | null> {
    const row = await this.db.prepare("DELETE FROM evolt_scans WHERE id = ? RETURNING *").bind(id).first<Row>();
    return row ? toEvoltScan(row) : null;
  }

  // ---------- 訓練 ----------

  async insertWorkout(w: NewWorkout): Promise<WorkoutLog> {
    const row = await this.db
      .prepare(
        `INSERT INTO workout_logs (workout_date, split_name, duration_min, rpe, notes)
         VALUES (?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(w.workout_date, w.split_name, n(w.duration_min), n(w.rpe), n(w.notes))
      .first<Row>();
    if (!row) throw new Error("寫入訓練紀錄失敗");
    return toWorkout(row);
  }

  /** 由新到舊列出訓練。 */
  async listWorkouts(filter: DateRange & { split_name?: string; limit?: number }): Promise<WorkoutLog[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    rangeWhere("workout_date", filter, clauses, params);
    if (filter.split_name) {
      clauses.push("split_name = ?");
      params.push(filter.split_name);
    }
    params.push(filter.limit ?? 30);
    const { results } = await this.db
      .prepare(`SELECT * FROM workout_logs${whereSql(clauses)} ORDER BY workout_date DESC, id DESC LIMIT ?`)
      .bind(...params)
      .all<Row>();
    return results.map(toWorkout);
  }

  async deleteWorkout(id: number): Promise<WorkoutLog | null> {
    const row = await this.db.prepare("DELETE FROM workout_logs WHERE id = ? RETURNING *").bind(id).first<Row>();
    return row ? toWorkout(row) : null;
  }

  // ---------- 健身目標 ----------

  async insertGoal(g: NewGoal): Promise<FitnessGoal> {
    const row = await this.db
      .prepare(
        `INSERT INTO fitness_goals
           (title, category, metric_key, start_value, current_value, target_value, unit, direction, target_date, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(
        g.title,
        g.category,
        n(g.metric_key),
        n(g.start_value),
        n(g.current_value),
        n(g.target_value),
        n(g.unit),
        g.direction,
        n(g.target_date),
        g.status,
        n(g.notes),
      )
      .first<Row>();
    if (!row) throw new Error("寫入健身目標失敗");
    return toGoal(row);
  }

  async getGoal(id: number): Promise<FitnessGoal | null> {
    const row = await this.db.prepare("SELECT * FROM fitness_goals WHERE id = ?").bind(id).first<Row>();
    return row ? toGoal(row) : null;
  }

  async listGoals(filter: { status?: GoalStatus; category?: GoalCategory; limit?: number } = {}): Promise<FitnessGoal[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (filter.status) {
      clauses.push("status = ?");
      params.push(filter.status);
    }
    if (filter.category) {
      clauses.push("category = ?");
      params.push(filter.category);
    }
    params.push(filter.limit ?? 100);
    const order = `ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'achieved' THEN 2 ELSE 3 END,
      target_date IS NULL, target_date ASC, id ASC`;
    const { results } = await this.db
      .prepare(`SELECT * FROM fitness_goals${whereSql(clauses)} ${order} LIMIT ?`)
      .bind(...params)
      .all<Row>();
    return results.map(toGoal);
  }

  /** 部分更新；回傳更新後的目標，找不到時回傳 null。 */
  async updateGoal(id: number, patch: GoalPatch): Promise<FitnessGoal | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const col of GOAL_PATCH_COLUMNS) {
      if (patch[col] === undefined) continue;
      sets.push(`${col} = ?`);
      params.push(patch[col]);
    }
    if (sets.length === 0) return this.getGoal(id);
    sets.push("updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')");
    params.push(id);
    const row = await this.db
      .prepare(`UPDATE fitness_goals SET ${sets.join(", ")} WHERE id = ? RETURNING *`)
      .bind(...params)
      .first<Row>();
    return row ? toGoal(row) : null;
  }

  async deleteGoal(id: number): Promise<FitnessGoal | null> {
    const row = await this.db.prepare("DELETE FROM fitness_goals WHERE id = ? RETURNING *").bind(id).first<Row>();
    return row ? toGoal(row) : null;
  }

  /**
   * 各 Evolt 指標「最新一筆有該數值」的量測（可指定截止日期）。
   * 例如最新一筆量測沒有體脂率時，體脂率會取更早一筆有填的量測。
   */
  async latestEvoltReadings(asOf?: string): Promise<EvoltReadings> {
    const entries = await Promise.all(
      EVOLT_GOAL_METRICS.map(async (metric) => {
        const clauses = [`${metric} IS NOT NULL`];
        const params: unknown[] = [];
        if (asOf) {
          clauses.push("scan_date <= ?");
          params.push(asOf);
        }
        const row = await this.db
          .prepare(`SELECT id, scan_date, ${metric} AS value FROM evolt_scans${whereSql(clauses)} ORDER BY scan_date DESC, id DESC LIMIT 1`)
          .bind(...params)
          .first<Row>();
        return row ? ([metric, { value: Number(row.value), scan_id: Number(row.id), scan_date: String(row.scan_date) }] as const) : null;
      }),
    );
    const out: EvoltReadings = {};
    for (const e of entries) if (e) out[e[0]] = e[1];
    return out;
  }

  // ---------- 使用者設定 ----------

  async getUserSettings(): Promise<UserSettings | null> {
    const row = await this.db.prepare("SELECT * FROM user_settings WHERE id = 1").first<Row>();
    return row ? toUserSettings(row) : null;
  }

  async upsertUserSettings(s: { timezone: string }): Promise<UserSettings> {
    const row = await this.db
      .prepare(
        `INSERT INTO user_settings (id, timezone) VALUES (1, ?)
         ON CONFLICT (id) DO UPDATE SET timezone = excluded.timezone,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         RETURNING *`,
      )
      .bind(s.timezone)
      .first<Row>();
    if (!row) throw new Error("寫入使用者設定失敗");
    return toUserSettings(row);
  }

  /** 清除使用者設定（回到 env.TIMEZONE）；回傳是否有刪除資料。 */
  async clearUserSettings(): Promise<boolean> {
    const res = await this.db.prepare("DELETE FROM user_settings WHERE id = 1").run();
    return (res.meta.changes ?? 0) > 0;
  }
}
