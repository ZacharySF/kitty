/** What a press means where one can draw: for the canvas and for maps alike, with a pen, a mouse or a finger. */
type Contact = { pointerType: string; button: number; buttons: number };
export type Press = "tool" | "erase" | "lasso" | "pan" | "ignore";

/**
 * The eraser end erases; the lower button on the barrel picks up with a loop, the upper one moves the page. A finger is a
 * resting palm while the pen is near, and only moves the page where `penOnly` says so.
 */
export function pressOf(event: Contact, near: boolean, penOnly = false): Press {
  if (event.pointerType === "pen") {
    if (event.button === 5 || event.buttons & 32) return "erase";
    if (event.button === 2 || event.buttons & 2) return "lasso";
    if (event.button === 1 || event.buttons & 4) return "pan";
    return "tool";
  }
  if (event.pointerType === "touch") return near ? "ignore" : penOnly ? "pan" : "tool";
  return event.button === 1 ? "pan" : "tool";
}

/** A palm comes down a little before the pen and leaves a little after it, in ms. */
const PALM = 500;
/** Whether the pen is over the page, on it, or was a moment ago. */
export class PenNear {
  #over = false;
  #seen = -Infinity;
  note(event: { pointerType: string; type: string }) {
    if (event.pointerType !== "pen") return;
    this.#over = event.type !== "pointerleave" && event.type !== "pointercancel";
    this.#seen = performance.now();
  }
  get near() { return this.#over || performance.now() - this.#seen < PALM; }
}

/** Every sample of a move, however many the engine put in it. */
export function samplesOf(event: PointerEvent): PointerEvent[] {
  const all = event.getCoalescedEvents?.() ?? [];
  return all.length ? all : [event];
}
/** The pressure of a sample: half where the device has none, as a mouse. */
export const pressureOf = (event: PointerEvent) => (event.pressure > 0 ? Math.min(1, event.pressure) : 0.5);
