import type { Component } from "svelte";
import type { WidgetLook, WidgetLookProps } from "../types";

/** The pipeline widget's looks; the first is its default. */
export const LOOKS: WidgetLook[] = [
  { id: "ticker", label: "Ticker with trends", load: () => import("./Ticker.svelte") },
  { id: "rings", label: "Ring and icons", load: () => import("./Rings.svelte") },
  { id: "funnel", label: "Tonal funnel", load: () => import("./Funnel.svelte") },
  { id: "stage-tiles", label: "Stage tiles", load: () => import("./Tiles.svelte") },
  { id: "pill-rows", label: "Pill rows", load: () => import("./Pills.svelte") },
  { id: "standby", label: "StandBy month", load: () => import("./StandBy.svelte") },
  { id: "classic", label: "Classic", load: () => import("../../../HomePipeline.svelte") as unknown as Promise<{ default: Component<WidgetLookProps> }> },
];
