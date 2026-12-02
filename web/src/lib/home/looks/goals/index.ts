import type { Component } from "svelte";
import type { WidgetLook, WidgetLookProps } from "../types";

/** The goals widget's looks (the Goals & flashcards design lab's options); the first is its default. */
export const LOOKS: WidgetLook[] = [
  { id: "battery-bars", label: "Battery bars", load: () => import("./BatteryBars.svelte") },
  { id: "rings", label: "Rings, percent inside", load: () => import("./Rings.svelte") },
  { id: "big-number", label: "Big number", load: () => import("./BigNumber.svelte") },
  { id: "tonal-tiles", label: "Tonal tiles that fill", load: () => import("./TonalTiles.svelte") },
  { id: "pill-rows", label: "Pill rows", load: () => import("./PillRows.svelte") },
  { id: "hero-goal", label: "Hero goal", load: () => import("./HeroGoal.svelte") },
  { id: "classic", label: "Classic gauges", load: () => import("../../../HomeGoals.svelte") as unknown as Promise<{ default: Component<WidgetLookProps> }> },
];
