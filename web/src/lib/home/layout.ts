/**
 * Home's saved arrangement (the build's `ui.home.columns` and `ui.home.hidden`): which of
 * home's widgets are drawn, in which column and order. Pure, so Node tests can import it.
 */
import type { ModuleId } from "../api";
import { pickTile } from "./looks/tiles/index.ts";

export const HOME_WIDGETS = [
  { id: "agenda", title: "Today", modules: ["workspace"], column: 0 },
  { id: "note", title: "Quick note", modules: ["workspace"], column: 0 },
  { id: "focus", title: "Focus", modules: ["workspace"], column: 0, small: true },
  { id: "next", title: "Up next", modules: ["workspace", "applyai"], column: 1 },
  { id: "agents", title: "Agents", modules: ["terminal"], column: 1 },
  { id: "session", title: "Agent session", modules: ["terminal"], column: 1 },
  { id: "goals", title: "Goals", modules: [], column: 1, library: true },
  { id: "week", title: "This week", modules: ["workspace"], column: 0, library: true },
  { id: "cards", title: "Flashcards", modules: ["workspace"], column: 0, library: true, small: true },
  { id: "pipeline", title: "Applications", modules: ["applyai"], column: 1, library: true },
  { id: "clock", title: "Clock", modules: [], column: 0, library: true, small: true },
] as const satisfies readonly Widget[];
/**
 * `modules`: the widget draws when any of them is on (none: always). `library`: it waits
 * in edit mode's Widgets menu until it is added or a template places it, so home stays as it
 * was for everyone who has not asked for it. `small`: as a tile it needs only half a column,
 * so two small ones next to each other in a column share a row.
 */
type Widget = { id: string; title: string; modules: readonly ModuleId[]; column: number; library?: boolean; small?: boolean };
/** Whether `id` is a small widget. */
export const isSmall = (id: string) => HOME_WIDGETS.some((widget) => widget.id === id && "small" in widget);
const drawable = (widget: Widget, enabled: readonly string[]) => !widget.modules.length || widget.modules.some((module) => enabled.includes(module));
export type HomeWidgetId = (typeof HOME_WIDGETS)[number]["id"];
export type HomeLayout = { columns: string[][]; hidden: string[] };


/**
 * The columns to draw. A saved id this build does not know, or whose modules are all off,
 * keeps its place in the file and is skipped; a widget the file neither places nor hides
 * joins its usual column, so a new widget shows for people with a saved arrangement.
 */
export function resolveHome(saved: HomeLayout, enabled: readonly string[]): HomeWidgetId[][] {
  const drawn = (id: string) => HOME_WIDGETS.find((widget) => widget.id === id && drawable(widget, enabled))?.id;
  const columns = saved.columns.map((column) => column.flatMap((id) => (saved.hidden.includes(id) ? [] : drawn(id) ?? [])));
  const placed = new Set<string>([...saved.columns.flat(), ...saved.hidden]);
  for (const widget of HOME_WIDGETS) {
    if (placed.has(widget.id) || "library" in widget || !drawn(widget.id)) continue;
    while (columns.length <= widget.column) columns.push([]);
    columns[widget.column].push(widget.id);
  }
  return columns.filter((column) => column.length);
}

/** Edit mode arranges two columns: beside Rika's panel a third never fits (a saved third still draws, wrapped). */
export const MAX_COLUMNS = 2;

/**
 * Edit mode's one move: `id` leaves wherever it is and lands in `column` just before
 * `before` (at the end without it). A column index one past the last starts a new column,
 * up to MAX_COLUMNS.
 * Emptied columns stay until the arrangement is saved, so indexes hold during a drag.
 */
export function placeWidget(columns: HomeWidgetId[][], id: HomeWidgetId, column: number, before?: HomeWidgetId): HomeWidgetId[][] {
  const next = columns.map((items) => items.filter((item) => item !== id));
  while (next.length <= Math.min(column, MAX_COLUMNS - 1)) next.push([]);
  const target = next[Math.min(column, MAX_COLUMNS - 1)];
  const at = before && before !== id ? target.indexOf(before) : -1;
  target.splice(at < 0 ? target.length : at, 0, id);
  return next;
}

/** The widgets that can be drawn and are not placed: edit mode's Widgets menu (home's, and a page's in page edit mode). */
export function spareWidgets(columns: HomeWidgetId[][], enabled: readonly string[]) {
  const placed = new Set<string>(columns.flat());
  return HOME_WIDGETS.filter((widget) => !placed.has(widget.id) && drawable(widget, enabled));
}

/**
 * What Done writes to the build: the edited columns, and as hidden every drawable widget
 * left off (plus what was hidden before and still is). A widget whose module is off is
 * neither, so it joins its usual column when the module comes on.
 */
export function savedHome(columns: HomeWidgetId[][], previous: HomeLayout, enabled: readonly string[]): HomeLayout {
  const placed = new Set<string>(columns.flat());
  // A library widget left off needs no entry: it never joins home by itself.
  const hidden = new Set([...previous.hidden, ...spareWidgets(columns, enabled).filter((widget) => !("library" in widget)).map((widget) => widget.id)]);
  return { columns: columns.filter((column) => column.length), hidden: [...hidden].filter((id) => !placed.has(id)) };
}

/** A column's share of the board: between these, in steps of 0.05 (1 is an even share). */
export const WIDTH_LIMITS = { min: 0.6, max: 1.4, step: 0.05 };
/** Rika's share of home's width when it is set by hand; 0 keeps the usual width. */
export const RIKA_LIMITS = { min: 0.2, max: 0.45, step: 0.01 };

const snap = (value: number, { min, max, step }: { min: number; max: number; step: number }) =>
  Math.round(Math.min(max, Math.max(min, value)) / step) * step;

/**
 * Two columns' shares from where the splitter between them sits (`fraction` of the board's
 * width, 0 to 1): they always add up to 2, so an even split is [1, 1].
 */
export function splitWidths(fraction: number): [number, number] {
  const first = Number(snap(fraction * 2, WIDTH_LIMITS).toFixed(2));
  return [first, Number((2 - first).toFixed(2))];
}

/** The saved shares as one per drawn column: a missing, extra or out-of-range entry is an even share. */
export function columnShares(saved: readonly number[], count: number): number[] {
  return Array.from({ length: count }, (_, index) => {
    const value = saved[index];
    return typeof value === "number" && value >= 0.5 && value <= 1.5 ? value : 1;
  });
}

/** Rika's share from where its splitter sits (`fraction` of home's width taken by Rika). */
export function rikaShare(fraction: number): number {
  return Number(snap(fraction, RIKA_LIMITS).toFixed(2));
}

/**
 * Where Rika's panel stands on home (the build's `ui.home.rika_side`): left of the widgets unless moved; the middle is between the two widget columns;
 * on top, full width above them; floating, a window over home that moves (its place the build's `ui.home.rika_float`).
 */
export const RIKA_SIDES = ["left", "middle", "right", "top", "floating"] as const;
export type RikaSide = (typeof RIKA_SIDES)[number];

/** The side to draw with `columns` widget columns side by side: a middle without two of them, or a side this build does not know, is the left. */
export function rikaSide(saved: unknown, columns: number): RikaSide {
  const side = RIKA_SIDES.find((item) => item === saved) ?? "left";
  return side === "middle" && columns < 2 ? "left" : side;
}

/** The share of home's height, from its top, where a dragged Rika lands on top. */
export const TOP_ZONE = 0.22;

/**
 * Where a dragged Rika lands: on top over the band along home's top (`down`, a fraction of home's height), else the third
 * of home the pointer is over (`fraction` of home's width), or the half with fewer than two columns.
 */
export function rikaSideAt(fraction: number, columns: number, down = 1): RikaSide {
  if (down < TOP_ZONE) return "top";
  if (columns < 2) return fraction < 0.5 ? "left" : "right";
  return fraction <= 1 / 3 ? "left" : fraction < 2 / 3 ? "middle" : "right";
}

/**
 * One arrow key on Rika's handle: the next place to the left (-1) or right (1), stopping at the ends. The keys keep to
 * the columns' row: from the top or a floating window they go to that end of it.
 */
export function nextRikaSide(side: RikaSide, direction: -1 | 1, columns: number): RikaSide {
  const places = RIKA_SIDES.filter((item) => item === "left" || item === "right" || (item === "middle" && columns >= 2));
  const at = places.indexOf(rikaSide(side, columns));
  if (at < 0) return direction < 0 ? "left" : "right";
  return places[Math.min(places.length - 1, Math.max(0, at + direction))];
}

/**
 * A floating Rika's window: its usual size, the least it shrinks to, how far it keeps from home's edges when it first
 * opens, and one arrow key's move, in pixels.
 */
export const FLOAT_LIMITS = { width: 400, height: 540, minWidth: 300, minHeight: 280, margin: 24, step: 16 };
export type FloatBox = { x: number; y: number; w: number; h: number };
type Room = { width: number; height: number };

/** `box` inside `room`: no larger than it, no edge past its edges. */
function within({ x, y, w, h }: FloatBox, room: Room): FloatBox {
  const width = Math.min(Math.max(w, FLOAT_LIMITS.minWidth), room.width);
  const height = Math.min(Math.max(h, FLOAT_LIMITS.minHeight), room.height);
  return { x: Math.min(Math.max(0, x), room.width - width), y: Math.min(Math.max(0, y), room.height - height), w: width, h: height };
}

/** The window's place in `room` (home's box) from the saved `x,y,w,h` (pixels from home's top left); none, or a malformed one, is home's top right. */
export function floatBox(saved: unknown, room: Room): FloatBox {
  const parts = typeof saved === "string" && /^\d+,\d+,\d+,\d+$/.test(saved) ? saved.split(",").map(Number) : null;
  if (parts) return within({ x: parts[0], y: parts[1], w: parts[2], h: parts[3] }, room);
  const { width, height, margin } = FLOAT_LIMITS;
  return within({ x: room.width - width - margin, y: margin, w: width, h: height }, room);
}

/** The window moved by `dx`, `dy`, still inside `room`. */
export function moveFloat(box: FloatBox, dx: number, dy: number, room: Room): FloatBox {
  return within({ ...box, x: box.x + dx, y: box.y + dy }, room);
}

/** What the build keeps for `box`: `x,y,w,h` in whole pixels. */
export function floatValue(box: FloatBox): string {
  return [box.x, box.y, box.w, box.h].map((value) => Math.max(0, Math.round(value))).join(",");
}

/** A chat start's rail (look C): Today and Up next, each while one of its modules is on. */
export function chatRail(enabled: readonly string[]): HomeWidgetId[] {
  return (["agenda", "next"] as const).filter((id) => drawable(HOME_WIDGETS.find((widget) => widget.id === id)!, enabled));
}

/**
 * A widget's height set by hand, in pixels: on an 8px grid, between these (the build keeps
 * `ui.home.heights`, one `widget:pixels` entry per sized widget; the rest are as tall as their content).
 * `key` is one press of Shift + Up or Down on a widget's handle.
 */
export const HEIGHT_LIMITS = { min: 120, max: 1600, step: 8, key: 40 };

/** `pixels` on the grid and within the limits. */
export function snapHeight(pixels: number): number {
  return snap(pixels, HEIGHT_LIMITS);
}

/** The height `widget` was given, or null when it has none (a value off the grid or out of range is brought onto it). */
export function widgetHeight(heights: readonly string[], widget: string): number | null {
  const entry = heights.find((item) => item.startsWith(`${widget}:`));
  const pixels = Number(entry?.slice(widget.length + 1));
  return entry && Number.isFinite(pixels) ? snapHeight(pixels) : null;
}

/** `heights` with `widget` given `pixels`, or back to its content's height (null); other widgets' entries are kept. */
export function withHeight(heights: readonly string[], widget: string, pixels: number | null): string[] {
  const rest = heights.filter((item) => !item.startsWith(`${widget}:`));
  return pixels === null ? rest : [...rest, `${widget}:${snapHeight(pixels)}`];
}

/**
 * Home's look (the build's `ui.home.density`, `frame` and `corners`, each with the value home has always
 * had first, and the Widget looks module's tile system `tile`, home/looks/tiles/index.ts).
 */
export const HOME_DENSITIES = ["comfortable", "compact", "spacious"] as const;
export const HOME_FRAMES = ["open", "panel", "outline"] as const;
export const HOME_CORNERS = ["rounded", "square", "round"] as const;
export type HomeLook = { density: (typeof HOME_DENSITIES)[number]; frame: (typeof HOME_FRAMES)[number]; corners: (typeof HOME_CORNERS)[number]; tile: string };

/** The look to draw: a missing value, or one this build does not know, is the usual one (the tile system as picked; the module decides whether it draws). */
export function homeLook(saved: { density?: unknown; frame?: unknown; corners?: unknown; tile?: unknown }): HomeLook {
  const known = <T extends string>(values: readonly T[], value: unknown): T => values.find((item) => item === value) ?? values[0];
  return {
    density: known(HOME_DENSITIES, saved.density), frame: known(HOME_FRAMES, saved.frame), corners: known(HOME_CORNERS, saved.corners),
    tile: pickTile(saved.tile, true),
  };
}

/**
 * A widget's width set by hand (the build keeps `ui.home.spans`, one `widget:halves` entry per
 * widget: 1 for half its column, 2 for all of it): a half takes half its column's row, so two
 * halves next to each other stand side by side; a half with no half beside it still fills its row.
 */
export type Span = "half" | "full";
const HALVES: Record<Span, string> = { half: "1", full: "2" };
export function widgetSpan(spans: readonly string[], widget: string): Span | null {
  const value = spans.find((item) => item.startsWith(`${widget}:`))?.slice(widget.length + 1);
  return value === HALVES.half ? "half" : value === HALVES.full ? "full" : null;
}

/** `spans` with `widget` given `span`, or back to its usual width (null); other widgets' entries are kept. */
export function withSpan(spans: readonly string[], widget: string, span: Span | null): string[] {
  const rest = spans.filter((item) => !item.startsWith(`${widget}:`));
  return span ? [...rest, `${widget}:${HALVES[span]}`] : rest;
}

/** Whether `widget` takes half a row: as set by hand, else only a small widget drawn as a tile (`tiled`). */
export function isHalf(spans: readonly string[], widget: string, tiled: boolean): boolean {
  const span = widgetSpan(spans, widget);
  return span ? span === "half" : tiled && isSmall(widget);
}
