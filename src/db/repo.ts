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
}
