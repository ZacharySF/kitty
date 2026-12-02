import type { Component } from "svelte";
import type { WidgetLook, WidgetLookProps } from "../types";

/** The clock widget's looks; the first is its default. */
export const LOOKS: WidgetLook[] = [
  { id: "class-dial", label: "Classes on the dial", load: () => import("./ClassDial.svelte") },
  { id: "stadium-clock", label: "Stadium clock", load: () => import("./StadiumClock.svelte") },
  { id: "giant-digits", label: "Giant digits", load: () => import("./GiantDigits.svelte") },
  { id: "countdown-bars", label: "Countdown bars", load: () => import("./CountdownBars.svelte") },
  { id: "time-strip", label: "Time and week", load: () => import("./TimeStrip.svelte") },
  { id: "pill-rows", label: "Pill rows", load: () => import("./PillRows.svelte") },
  { id: "classic", label: "Classic", load: () => import("../../../HomeClock.svelte") as unknown as Promise<{ default: Component<WidgetLookProps> }> },
];
