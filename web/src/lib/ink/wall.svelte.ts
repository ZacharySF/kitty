import { api } from "../api";
import type { CanvasDocument } from "../notesCanvas";

/** Whether there is another screen for the page, and whether it is shown there: the desktop app says so (desktop/src/wall.rs). */
type Wall = { there: boolean; on: boolean };
const told = () => (window as { __KITTY_WALL__?: Wall }).__KITTY_WALL__;
class WallState {
  there = $state(false);
  on = $state(false);
  constructor() { this.#take(told()); addEventListener("kitty:wall", () => this.#take(told())); }
  #take(wall?: Wall) { this.there = !!wall?.there; this.on = !!wall?.on; }
  /** Shows it there, or no longer. */
  show(on: boolean): Promise<unknown> { return api("/desktop/command", { command: on ? "wall-on" : "wall-off" }); }
}
export const wall = new WallState();
/** Every element of a page, or those a replay has written so far. */
export const writtenOf = (doc: CanvasDocument, shade?: (e: CanvasDocument["elements"][number]) => number) => (shade ? doc.elements.filter(shade) : doc.elements);
