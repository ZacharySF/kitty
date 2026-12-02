/** What the Goals looks draw, from the goals route (kitty.web_goals); pure. */
import { amount, measureTarget, percent } from "../../../goals/goals.ts";
import type { Goal } from "../../../goals/goals";

/** Home shows the first three active goals, as the shipping widget does. */
export const activeGoals = (all: Goal[]) => all.filter((goal) => goal.status === "active").slice(0, 3);

/** How far along a goal is, 0–100. */
export const goalPercent = (goal: Pick<Goal, "progress">) => percent(goal.progress);

/** "90d left", "today", "past due"; "" without a target date. */
export const daysShort = (days: number | null) =>
  days === null ? "" : days < 0 ? "past due" : days === 0 ? "today" : `${days}d left`;

/** The first measure counted: "12 of 30 applications sent", "33 of 60 min"; "" without one. */
export function measureLine(goal: Pick<Goal, "measures">): string {
  const measure = goal.measures[0];
  if (!measure) return "";
  const count = `${amount(measure.current)} of ${measureTarget(measure)}`;
  if (measure.unit.trim() || !measure.label.trim()) return count;
  // A sentence-case label reads on in lower case; one that starts with an acronym keeps it.
  const label = measure.label.trim();
  return `${count} ${/^.[^A-Z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label}`;
}

const ICONS: Record<string, string> = { applications: "applications", study_minutes: "study", tasks_done: "check", math_mastered: "math" };
/** A goal's glyph: what its first measure counts, else the Goals glyph. */
export const goalIcon = (goal: Pick<Goal, "measures">) => ICONS[goal.measures[0]?.auto ?? ""] ?? "goals";

/** A goal's colour on home: its place, as the shipping widget colours it. */
export const goalTone = (index: number) => `var(--tile-${index + 1})`;

/**
 * The hero's ticks: one per step of its only measure when the steps are few and whole (12 of
 * 30 applications), else twenty shares of its progress.
 */
export function goalSteps(goal: Pick<Goal, "measures" | "progress">): { count: number; done: number } {
  const [measure, ...more] = goal.measures;
  if (measure && !more.length && Number.isInteger(measure.target) && measure.target >= 2 && measure.target <= 40) {
    return { count: measure.target, done: Math.max(0, Math.min(measure.target, Math.floor(measure.current))) };
  }
  return { count: 20, done: Math.round((goalPercent(goal) / 100) * 20) };
}

/** The goal due first: past due before due, undated goals last; ties keep their order. */
export function soonest<T extends Pick<Goal, "days_left">>(goals: T[]): T | undefined {
  const key = (goal: T) => goal.days_left ?? Number.POSITIVE_INFINITY;
  return goals.reduce<T | undefined>((best, goal) => (!best || key(goal) < key(best) ? goal : best), undefined);
}
