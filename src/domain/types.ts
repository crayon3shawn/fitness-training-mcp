export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack", "supplement"] as const;
export type MealType = (typeof MEAL_TYPES)[number];

export const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "早餐",
  lunch: "午餐",
  dinner: "晚餐",
  snack: "點心",
  supplement: "補充品",
};

/** 正餐（用於缺餐提醒）。 */
export const MAIN_MEALS = ["breakfast", "lunch", "dinner"] as const satisfies readonly MealType[];

export interface Macros {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export const MACRO_KEYS = ["kcal", "protein_g", "carbs_g", "fat_g"] as const;
export type MacroKey = (typeof MACRO_KEYS)[number];

export const MACRO_LABELS: Record<MacroKey, string> = {
  kcal: "熱量",
  protein_g: "蛋白質",
  carbs_g: "碳水",
  fat_g: "脂肪",
};

export const MACRO_UNITS: Record<MacroKey, string> = {
  kcal: "kcal",
  protein_g: "g",
  carbs_g: "g",
  fat_g: "g",
};

export interface NutritionTarget extends Macros {
  id: number;
  effective_date: string;
  notes: string | null;
  created_at: string;
}

export interface DietLog extends Macros {
  id: number;
  log_date: string;
  meal_type: MealType;
  item: string;
  is_estimated: boolean;
  notes: string | null;
  created_at: string;
}

export interface EvoltScan {
  id: number;
  scan_date: string;
  weight_kg: number;
  body_fat_pct: number | null;
  skeletal_muscle_kg: number | null;
  lean_body_mass_kg: number | null;
  bmr_kcal: number | null;
  tee_kcal: number | null;
  notes: string | null;
  created_at: string;
}

export interface WorkoutLog {
  id: number;
  workout_date: string;
  split_name: string;
  duration_min: number | null;
  rpe: number | null;
  notes: string | null;
  created_at: string;
}
