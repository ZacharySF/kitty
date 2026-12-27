import type { Layout } from "./packages/resume-heatmap/src/layout.ts";
import type { Scan } from "./packages/resume-heatmap/src/simulate.ts";

export type { Heat } from "./packages/resume-heatmap/src/heat.ts";
export { addFixation, CELL, emptyHeat, heatmap, textMask } from "./packages/resume-heatmap/src/heat.ts";
export type { Layout } from "./packages/resume-heatmap/src/layout.ts";
export { buildLayout } from "./packages/resume-heatmap/src/layout.ts";
export type { Fixation, Scan } from "./packages/resume-heatmap/src/simulate.ts";
export { simulate } from "./packages/resume-heatmap/src/simulate.ts";

export type Role = { level: "intern" | "job"; group: string; name: string; search: string | null };
/** A posting read for what it asks for. `group` is the field, "" when the text points nowhere. */
export type Posting = {
  title: string; company: string; level: "internship" | "full-time"; group: string; titleTerms: string[];
  required: string[]; preferred: string[]; majors: string[]; citizen: boolean; clearance: boolean;
};
type Answer = { title: string; company: string; level: Posting["level"]; required: string[]; preferred: string[]; majors: string[] };
/** The answer without what the text does not name, and with the field the text supports most. */
export function verify(answer: Answer, text: string): Posting;

/** What the postings behind a role name, each with the percent of them that do. `degrees`: of those that name a degree, how many ask for a bachelor's. */
export type AskedOf = { n: number; employers: number; parts: { name: string; share: number; label?: "required" | "preferred" }[]; majors: [string, number][]; degrees: number[]; pooled: boolean; citizen: number; clearance: number };
export function askedOf(key: string, posting?: Posting | null): AskedOf | null;
/** The day the postings were counted. */
export const BUILT: string;
/** One skill of the list: shown in a line, only listed, or missing. `lines` and `at` are places in the layout's lines. */
export type Found = {
  say: string; share: number; label?: "required" | "preferred"; covered: number; present: number; credit: number; seen: number;
  parts: { name: string; state: "shown" | "listed" | "missing"; lines: number[]; at?: number[] }[];
};
/** One job or project: how much of it is about the role, from 0 to 1. `known`: it says what it is about. */
export type Work = { head: number[]; body: number[]; hits: number[]; title: boolean | null; known: boolean; lines: number; score: number };
export type Parts = { requirements: number; visibility: number; clarity: number; degree: number | null; relevance: number | null; relevanceGate: number | null };
/** `a`: what the role asks for. `listed` and `bullets`: how much of that is anywhere on the page, and in a line. */
export type Scored = Parts & { a: AskedOf; found: Found[]; listed: number | null; bullets: number; relMargin: number; rel: { score: number; entries: Work[] } | null; typical: number | null };
export function scoreRole(layout: Layout, scans: Scan[], roles: Record<string, Role>, key: string, given: { posting?: Posting | null; clarity: number }): Scored;
export type Range = { score: number; low: number; high: number };
export function overall(parts: Parts, error?: { relevanceGate?: number }): Range;
export function totals(found: Found[], scans: Scan[]): { credited: number; visible: number };
export function requirementsScale(field: string): number;
/** The points of Requirements one more skill is worth. */
export function worth(found: Found[], one: Found): number;
/** The education section against the degrees they name: one of those, another, none found, or null when they name none. */
export type Degree = { state: "match" | "other" | "none" | null; mine: string[]; hit: string[] };
export function degreeFit(layout: Layout, asked: AskedOf): Degree;
/** FLOOR: what a skill in a line counts for before the job it stands under is considered. */
export const TUNE: { FLOOR: number };

export type Check = { id: string; ok: boolean; good: string; bad: string; why: string; lines: number[] };
/** The checks that do not say what a habit says already; and everything that fails, each once. */
export function distinct(habits: Check[], checks: Check[]): Check[];
export function mergeFixes(habits: Check[], checks: Check[]): Check[];
/** One thing to do first. `key` names what it is about: "skill:Git", "work:0", "fix:dates", "degree". */
export type Action = { kind: "skill" | "work" | "habit" | "check" | "gpa" | "degree"; key: string; title: string; why: string; points?: number | null; lines?: number[] };
export function topActions(given: { gaps: Found[]; points: (one: Found) => number; entries: Work[]; habits: Check[]; checks: Check[]; degree: Degree | null; text: (lines: number[]) => string; limit?: number }): Action[];
export function resumeBrief(given: {
  fit: Range; parts: Parts; quick: number; usual: number; seconds: { quick: number; usual: number }; gaps: number; listed: number; offTopic: number; entries: number; actions: Action[];
}): { lines: string[] };
export function habits(layout: Layout): Check[];
export function clarity(checks: Check[]): number;
export function quality(layout: Layout): Range & { parts: Record<"impact" | "specificity" | "layout" | "completeness" | "length", number | null>; checks: Check[]; layoutChecks: Check[] };
export function mostRead(layout: Layout, scans: Scan[], count?: number): { line: number; seen: number; text: string }[];

/** What real resumes score: 21 points from the lowest to the highest, for each field and for quality. */
export const CALIBRATION: { fit: Record<string, { resumes: number; q: number[] }>; quality: { resumes: number; q: number[] } };
/** The share of those that scored below a value, in words: "80%", "over 95%". */
export function beats(points: number[], value: number): string;

export const LISTED_ROLES: Record<string, Role>;
export function matches(query: string, roles: Record<string, Role>, level?: Role["level"]): { key: string; role: Role }[];
export function postingRole(posting: Posting): Role;
export function roleField(role: Role): string;
/** The kind of job within its field, and the kinds of a field in their order. */
export function subgroup(role: Role): string;
export function subgroups(field: string): string[];
/** O*NET 31.1: the occupations behind a role, how much preparation they take, the usual education with how many have it and how many a bachelor's or more, and the main tasks. */
export const WORK_ID: Record<string, string>;
export const WORK: Record<string, [string[], number, [string, number, number] | null, string[]]>;
export const SKILLS: Record<string, unknown>;
export function skillFind(name: string): RegExp;
export const MAJORS: Record<string, RegExp>;
