/** The pen he had before the one he has: what he writes with as long as he holds the lower button while the tip is down. */
import { PENS, type Nib } from "./inks.ts";

export type Pen = { tool: "pen" | "highlighter"; nib: Nib; color: string };
/** Until there was another one: a marker. */
const MARKER: Pen = { tool: "highlighter", nib: "even", color: "#f3d27a" };
const KEY = "kitty.ink.before";
const same = (a: Pen, b: Pen) => a.tool === b.tool && a.color === b.color && (a.tool === "highlighter" || a.nib === b.nib);
function read(): Pen {
  try {
    const { tool, nib, color } = JSON.parse(localStorage.getItem(KEY)!) as Pen;
    if (["pen", "highlighter"].includes(tool) && PENS.includes(nib) && /^#[0-9a-f]{6}$/i.test(color)) return { tool, nib, color };
  } catch { /* There was none. */ }
  return MARKER;
}

class OtherPen {
  #now: Pen | null = null;
  #wrote = false;
  #before: Pen | undefined;
  /** He has this one now. A colour he only passed on the way to another was never a pen of his. */
  holds(pen: Pen) {
    const was = this.#now;
    if (was && same(was, pen)) return;
    if (was && (this.#wrote || was.tool !== pen.tool || (pen.tool === "pen" && was.nib !== pen.nib))) {
      this.#before = was;
      try { localStorage.setItem(KEY, JSON.stringify(was)); } catch { /* Until the app closes. */ }
    }
    this.#now = pen;
    this.#wrote = false;
  }
  wrote() { this.#wrote = true; }
  /** With the eraser or the loop in the hand that is the pen he put down for it. */
  of(tool: string): Pen {
    const before = (this.#before ??= read()), now = this.#now;
    return now && tool !== "pen" && tool !== "highlighter" ? now : now && same(before, now) ? MARKER : before;
  }
}
export const otherPen = new OtherPen();
