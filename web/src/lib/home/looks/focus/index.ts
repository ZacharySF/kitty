import type { Component } from "svelte";
import type { WidgetLook, WidgetLookProps } from "../types";

/** The focus widget's looks; the first is its default. */
export const LOOKS: WidgetLook[] = [
  { id: "pill-timers", label: "Material timer pills", load: () => import("./PillTimers.svelte") },
  { id: "ring-percent", label: "Ring with percent", load: () => import("./RingPercent.svelte") },
  { id: "standby-digits", label: "StandBy digits", load: () => import("./StandbyDigits.svelte") },
  { id: "tonal-dial", label: "Tonal dial with FAB", load: () => import("./TonalDial.svelte") },
  { id: "cycle-track", label: "Cycle track", load: () => import("./CycleTrack.svelte") },
  { id: "study-queue", label: "Study queue rows", load: () => import("./StudyQueue.svelte") },
  // The shipping widget takes `onview` as required; the board always passes it.
  { id: "classic", label: "Classic", load: () => import("../../../HomeFocus.svelte") as Promise<{ default: Component<WidgetLookProps> }> },
];
