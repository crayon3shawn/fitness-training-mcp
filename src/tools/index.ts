import { getFitnessDashboard } from "./dashboard";
import { dietTools } from "./diet";
import { evoltTools } from "./evolt";
import { goalTools } from "./goals";
import type { ToolDefinition } from "./registry";
import { settingsTools } from "./settings";
import { workoutTools } from "./workout";

export const ALL_TOOLS: ToolDefinition[] = [...dietTools, ...evoltTools, ...workoutTools, ...goalTools, getFitnessDashboard, ...settingsTools];

export const TOOLS_BY_NAME = new Map(ALL_TOOLS.map((t) => [t.name, t]));
