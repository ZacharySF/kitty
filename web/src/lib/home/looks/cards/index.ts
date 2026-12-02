import type { Component } from "svelte";
import type { WidgetLook, WidgetLookProps } from "../types";

/** The cards widget's looks (the Goals & flashcards design lab's options); the first is its default. */
export const LOOKS: WidgetLook[] = [
  { id: "battery-bars", label: "Battery bars", load: () => import("./BatteryBars.svelte") },
  { id: "rings", label: "Ring, count inside", load: () => import("./Rings.svelte") },
  { id: "big-number", label: "Big number, sparkline", load: () => import("./BigNumber.svelte") },
  { id: "tonal-tiles", label: "Tonal deck tiles", load: () => import("./TonalTiles.svelte") },
  { id: "pill-rows", label: "Pill rows", load: () => import("./PillRows.svelte") },
  { id: "card-stack", label: "Card stack", load: () => import("./CardStack.svelte") },
  { id: "classic", label: "Classic count", load: () => import("../../../HomeCards.svelte") as unknown as Promise<{ default: Component<WidgetLookProps> }> },
];
