/** What a press means where one can draw: for the canvas and for maps alike, with a pen, a mouse or a finger. */
type Contact = { pointerType: string; button: number; buttons: number };
/** What is held of a pen, as Pointer Events count it: the tip, the lower button on the barrel, the upper one, the eraser end. */
export const TIP = 1, LOWER = 2, UPPER = 4, ERASER = 32, CONTACT = TIP | ERASER, BARREL = LOWER | UPPER;
/** Firefox on Linux gives a pen's buttons GTK's numbers: the lower one is a mouse's middle button there, the upper one its right one. */
const GTK = typeof navigator !== "undefined" && /Linux.*Firefox\//.test(navigator.userAgent);
export function heldOf({ pointerType, buttons }: { pointerType: string; buttons: number }, gtk = GTK): number {
  return gtk && pointerType === "pen" ? (buttons & ~BARREL) | (buttons & LOWER && UPPER) | (buttons & UPPER && LOWER) : buttons;
}
export type Press = "tool" | "erase" | "lasso" | "pan" | "ignore";

/**
 * What the pen does on a map: the eraser end erases, the lower button on the barrel picks up with a loop, the upper one moves
 * the map (on the canvas `buttons.svelte.ts` says it). A finger is a resting palm while the pen is near, and only moves the
 * page where `penOnly` says so.
 */
export function pressOf(event: Contact, near: boolean, penOnly = false): Press {
  if (event.pointerType === "pen") {
    const held = heldOf(event);
    if (event.button === 5 || held & ERASER) return "erase";
    if (held & LOWER) return "lasso";
    if (held & UPPER) return "pan";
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
