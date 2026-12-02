import type { Component } from "svelte";
import type { WidgetLook, WidgetLookProps } from "../types";

/** The agenda widget's looks (the Today design lab's options); the first is its default. */
export const LOOKS: WidgetLook[] = [
  { id: "date-tiles", label: "Date and tiles", load: () => import("./DateTiles.svelte") },
  { id: "event-tiles", label: "Event tiles", load: () => import("./EventTiles.svelte") },
  { id: "date-month", label: "Date and month", load: () => import("./DateMonth.svelte") },
  { id: "time-pills", label: "Time pills", load: () => import("./TimePills.svelte") },
  { id: "countdown", label: "Countdown", load: () => import("./Countdown.svelte") },
  { id: "day-bar", label: "Day as one bar", load: () => import("./DayBar.svelte") },
  { id: "pill-rows", label: "Pill rows", load: () => import("./PillRows.svelte") },
  // The shipping agenda before looks; it requires `revision` and `onview`, which the board always passes.
  { id: "classic", label: "Classic list", load: () => import("../../../TodayAgenda.svelte") as unknown as Promise<{ default: Component<WidgetLookProps> }> },
];
