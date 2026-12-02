import { navItem, visibleGroups, type AnyView, type Externals } from "./workspace.ts";

/**
 * A section's left rail (SectionRail.svelte): Career's (career/rail.ts) with its counts, and
 * Plan's and Study's, whose pages are their navigation group's. One place on any rail.
 * `count` is a live count, `urgent` when it asks for you.
 */
export type RailItem = { key: string; view: AnyView; label: string; icon: string; count?: { value: number; urgent: boolean } | null };
export type RailGroup = { label: string; places: RailItem[] };

/** The sections whose pages a rail lists straight from `navigationGroups`. */
export const RAIL_SECTIONS = ["Plan", "Study"] as const;
/** Home (the Rika button's) and the Brain (its own top-bar button, full-bleed) stand on no rail. */
const OFF_RAIL: Partial<Record<string, true>> = { today: true, brain: true };
/** Pages whose canvas wants the width: their rail starts as a strip of icons (Career's Resume Workshop too). */
const WIDE_EDITORS: Partial<Record<string, true>> = { notes: true, sheets: true, schema: true, documents: true, math: true, learnharness: true, aspire: true, workshop: true };

/**
 * Plan's or Study's rail for `view`: its group's enabled pages, add-ons included, in the
 * group's order, without home and the Brain. Null off those sections.
 */
export function sectionRail(view: AnyView, enabled: readonly string[], external: Externals = []): { label: string; places: RailItem[] } | null {
  if (OFF_RAIL[view]) return null;
  const group = visibleGroups(enabled, external)
    .find((item) => (RAIL_SECTIONS as readonly string[]).includes(item.label) && item.views.includes(view));
  if (!group) return null;
  const places = group.views.filter((item) => !OFF_RAIL[item])
    .flatMap((item) => { const nav = navItem(item, external); return nav ? [{ key: nav.id, view: nav.id, label: nav.label, icon: nav.icon }] : []; });
  return { label: group.label, places };
}

/** True for a page whose rail starts folded to icons. */
export function startsFolded(view: AnyView): boolean {
  return WIDE_EDITORS[view] === true;
}

/** The folded strip's mark for a count: a number when it asks for you, a plain dot otherwise, none at zero. */
export function railDot(count: RailItem["count"]): "number" | "dot" | null {
  if (!count || count.value === 0) return null;
  return count.urgent ? "number" : "dot";
}

/** A count as a rail prints it: 1,284 and, past 999 on the strip, 999+. */
export function countLabel(value: number, short = false): string {
  return short && value > 999 ? "999+" : value.toLocaleString("en-US");
}
