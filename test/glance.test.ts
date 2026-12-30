import { describe, expect, it } from "vitest";
import { buildGlance, GLANCE_MAX_NEXT, GLANCE_MAX_STATS } from "../src/domain/glance";

const day = (date: string, o: Partial<{ is_today: boolean; is_future: boolean; trained: boolean; splits: string[] }> = {}) => ({
  date, weekday: "", is_today: false, is_future: false, trained: false, splits: [], ...o,
});

const week = (trainedToday: boolean) => ({
  start: "2026-12-21",
  end: "2026-12-27",
  trained_days: trainedToday ? 2 : 1,
  stats: {} as any,
  days: [
    day("2026-12-21", { trained: true, splits: ["Legs"] }),
    day("2026-12-22"),
    day("2026-12-23"),
    day("2026-12-24", { is_today: true, trained: trainedToday, splits: trainedToday ? ["Push"] : [] }),
    day("2026-12-25", { is_future: true }),
    day("2026-12-26", { is_future: true }),
    day("2026-12-27", { is_future: true }),
  ],
});

const nutrition: any = {
  is_today: true,
  progress: { kcal: { consumed: 1234.4, target: 2200 } },
  missing_meals: [{ label: "Lunch" }, { label: "Dinner" }, { label: "Snack" }, { label: "Extra" }],
};

const goal = (title: string, pct: number | null, met = false): any => ({ title, progress_pct: pct, target_met: met, status: "active" });

describe("buildGlance (slim card content)", () => {
  it("caps stats at 3 and next-up at 4, and carries the dashboard URL", () => {
    const g = buildGlance({
      week: week(false) as any,
      nutrition,
      goals: [goal("Bench 100", 40), goal("Weight 75", 80), goal("Done", 100, true)],
      evolt: { scans: [{ scan_date: "2026-12-01", weight_kg: 78.04 }], trend: { total_change: { weight_kg: -1.04 } } as any },
      dashboardUrl: "https://w.example.workers.dev/dashboard",
    });
    expect(g.stats.length).toBeLessThanOrEqual(GLANCE_MAX_STATS);
    expect(g.next_up.length).toBeLessThanOrEqual(GLANCE_MAX_NEXT);
    expect(g.stats).toEqual([
      { label: "Sessions this week", value: "1/4" },
      { label: "Calories", value: "1234", detail: "of 2200 kcal" },
      { label: "Weight", value: "78 kg", detail: "-1 since first scan" },
    ]);
    expect(g.next_up[0]).toBe("Next session: today — 3 to go, 4 days left");
    expect(g.next_up).toContain("Log lunch");
    expect(g.dashboard_url).toBe("https://w.example.workers.dev/dashboard");
  });

  it("shows today's session as done once trained", () => {
    const g = buildGlance({ week: week(true) as any });
    expect(g.next_up).toEqual(["Today: done (Push)"]);
    expect(g.dashboard_url).toBeNull();
  });

  it("falls back to the top unmet goal when there is no body scan", () => {
    const g = buildGlance({ goals: [goal("Bench 100", 40), goal("Squat 140", 70), goal("Done", 100, true)] });
    expect(g.stats).toEqual([{ label: "Top goal", value: "70%", detail: "Squat 140" }]);
    expect(g.next_up).toEqual(["Squat 140 — 70%"]);
  });

  it("is empty with no data", () => {
    expect(buildGlance({})).toEqual({ stats: [], next_up: [], dashboard_url: null });
  });
});
