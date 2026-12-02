import type { Component } from "svelte";
import type { WidgetLook, WidgetLookProps } from "../types";

/**
 * The quick note widget's looks; the first is its default: the count square's count of
 * today's notes over the field with the mic beside it (the owner's F and D together), then
 * those two alone, the design lab's other options, and the widget as it shipped.
 */
export const LOOKS: WidgetLook[] = [
  { id: "count-mic", label: "Count and mic", load: () => import("./CountMic.svelte") },
  { id: "mic-field", label: "Mic beside the field", load: () => import("./MicField.svelte") },
  { id: "count-square", label: "Count square", load: () => import("./CountSquare.svelte") },
  { id: "tonal-pill", label: "Tonal pill", load: () => import("./TonalPill.svelte") },
  { id: "sticky", label: "Last note as sticky", load: () => import("./Sticky.svelte") },
  { id: "pill-rows", label: "Pill rows", load: () => import("./PillRows.svelte") },
  { id: "ghost-line", label: "Ghost line", load: () => import("./GhostLine.svelte") },
  {
    id: "classic",
    label: "Classic",
    // The shipping widget needs `onview`, which the board always passes.
    load: () => import("../../../HomeQuickNote.svelte") as unknown as Promise<{ default: Component<WidgetLookProps> }>,
  },
];
