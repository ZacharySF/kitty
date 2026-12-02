/**
 * Home's tile systems (the Widget looks module's Look, the build's `ui.home.tile`): the shape,
 * surface and type every home widget shares. Home draws `.home[data-tile=<id>]`; tiles.css (imported
 * by HomeWidget.svelte) turns the id into `--tile-*` tokens on each widget's slot, and Home paints the slot's surface from them.
 * Pure, so Node tests can import it.
 *
 * Tokens a look reads (tiles.css; defaults on :root, so a widget placed on another page has them too):
 * - `--tile-ink`, `--tile-muted`: text on the tile, AA on every theme.
 * - `--tile-well`, `--tile-well-hi`: inner shapes (tracks, fields, chips) and a highlighted one (the current item).
 * - `--tile-inner-radius`: nested shapes' corners.
 * - `--tile-accent`: the widget's colour (its tone, else the theme's accent; A tone per widget gives each widget a hue)
 *   for fills, strokes, rings, bars and icon circles; `--tile-on-accent`: ink on an `--tile-accent` fill;
 *   `--tile-accent-ink`: accent-coloured text that stays AA on the tile.
 * - `--tile-number-font`, `--tile-number-weight`, `--tile-number-tracking`: big figures.
 * - `--tile-title-font` (a `font` shorthand), `--tile-title-ink`: the widget's heading.
 * Home's own (looks rarely need them): `--tile-surface`, `--tile-toned-surface`, `--tile-edge`, `--tile-blur`,
 * and `--tile-sys-radius`/`-pad`/`-gap`, which Layout's Corners and Spacing scale into `--tile-radius`/`-pad`/`-gap`.
 */
export type TileSystem = { id: string; label: string };

/**
 * The owner's pick first (StandBy's giant numbers and coloured circles on frosted glass over the
 * theme's backdrop), then the design lab's options A–F (tonal steps of one hue; near-black StandBy;
 * no tiles, rows only; a hue per widget; glass; dense bento with mono figures), then the tiles home had before.
 */
export const TILES: readonly TileSystem[] = [
  { id: "standby-glass", label: "StandBy on glass" },
  { id: "tonal", label: "Material You tonal" },
  { id: "standby", label: "StandBy" },
  { id: "pill-rows", label: "Pill rows" },
  { id: "tone-per-widget", label: "A tone per widget" },
  { id: "glass", label: "Glass" },
  { id: "bento", label: "Dense bento" },
  { id: "classic", label: "Classic" },
];
export const DEFAULT_TILE = TILES[0].id;

/** The tile system home draws: with the module on, the saved one if this rika! knows it; otherwise the default. */
export function pickTile(saved: unknown, on: boolean): string {
  return on && TILES.some((tile) => tile.id === saved) ? (saved as string) : DEFAULT_TILE;
}
