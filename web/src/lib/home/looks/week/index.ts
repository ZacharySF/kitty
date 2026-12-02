import type { Component } from "svelte";
import type { WidgetLook, WidgetLookProps } from "../types";

/** The week widget's looks; the first is its default. */
export const LOOKS: WidgetLook[] = [
  { id: "day-rings", label: "Day rings", load: () => import("./DayRings.svelte") },
  { id: "day-pills", label: "Day pills", load: () => import("./DayPills.svelte") },
  { id: "circle-rows", label: "Coloured circles", load: () => import("./CircleRows.svelte") },
  { id: "big-date", label: "Big date, month", load: () => import("./BigDate.svelte") },
  { id: "hour-line", label: "Week and hour line", load: () => import("./HourLine.svelte") },
  { id: "pill-rows", label: "Pill rows", load: () => import("./PillRows.svelte") },
  { id: "classic", label: "Classic", load: () => import("../../../HomeWeek.svelte") as unknown as Promise<{ default: Component<WidgetLookProps> }> },
];
