import type { Scope } from "./exam.ts";

/** What his pages do for him the night before. */
export const WHAT = { sheet: "One sheet", replay: "Replay", corrected: "Corrected", numbers: "New numbers" } as const;
export type What = keyof typeof WHAT;
/** One of them, open for the pages of one exam: as the window's history keeps it, so that Back leads out of it and into it again. */
export type NightView = { what: What; scope: Scope };
