import type { Component } from "svelte";
import type { WidgetLook, WidgetLookProps } from "../types";

/** Up next's looks: the owner's pick (big count, one hero task) first, then the lab's other options, then the list it shipped as. */
export const LOOKS: WidgetLook[] = [
  { id: "hero-task", label: "Big count, hero task", load: () => import("./HeroTask.svelte") },
  { id: "pill-rows", label: "Pill rows", load: () => import("./PillRows.svelte") },
  { id: "grouped-by-kind", label: "Grouped by kind", load: () => import("./Groups.svelte") },
  { id: "day-ring-checklist", label: "Day ring checklist", load: () => import("./DayRing.svelte") },
  { id: "tile-per-item", label: "A tile per item", load: () => import("./TileGrid.svelte") },
  { id: "one-card-at-a-time", label: "One card at once", load: () => import("./Stack.svelte") },
  // The shipped list takes the board's revision and onview as required props; the board always passes both.
  { id: "classic", label: "Classic list", load: () => import("../../../HomeUpNext.svelte") as unknown as Promise<{ default: Component<WidgetLookProps> }> },
];
