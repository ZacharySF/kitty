import type { Component } from "svelte";
import type { WidgetLook, WidgetLookProps } from "../types";

/** The session widget's looks; the first is its default. */
export const LOOKS: WidgetLook[] = [
  { id: "ticker", label: "Ticker with trends", load: () => import("./Ticker.svelte") },
  { id: "rings", label: "Ring and stats", load: () => import("./Rings.svelte") },
  { id: "capsule", label: "Context capsule", load: () => import("./Capsule.svelte") },
  { id: "smart-tiles", label: "Smart tiles", load: () => import("./Tiles.svelte") },
  { id: "pill-rows", label: "Pill rows", load: () => import("./Pills.svelte") },
  { id: "standby", label: "StandBy meter", load: () => import("./StandBy.svelte") },
  { id: "classic", label: "Classic", load: () => import("../../../HomeSession.svelte") as unknown as Promise<{ default: Component<WidgetLookProps> }> },
];
