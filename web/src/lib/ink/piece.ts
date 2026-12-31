/** A piece of a page as a picture of its own: some elements in their own colours on nothing. */
import { drawInk, emptyDocument, isStroke, pagePainter, type Bounds, type CanvasElement } from "../notesCanvas";

/** Ink reaches a little past the line it was written on. */
export const PAST = 4;
/** The thinnest line that is still seen well, in px. */
const LEAST = 1.1;
/** `fine`: how thick a line is at most, in px, however large the piece is drawn. */
export type Drawn = { elements: readonly CanvasElement[]; at: Bounds; scale: number; paper: string; fine?: number };
/** For `use:`: draws the piece on a canvas, `PAST` px of room around it. */
export function piece(canvas: HTMLCanvasElement, drawn: Drawn) {
  const paint = ({ elements, at, scale, paper, fine = Infinity }: Drawn) => {
    const ratio = window.devicePixelRatio || 1, ctx = canvas.getContext("2d")!, [w, h] = [at.w * scale + 2 * PAST, at.h * scale + 2 * PAST];
    canvas.width = Math.ceil(w * ratio);
    canvas.height = Math.ceil(h * ratio);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * (PAST - at.x * scale), ratio * (PAST - at.y * scale));
    const painter = pagePainter({ ...emptyDocument(), elements: [...elements] }, new Map(), "", paper);
    for (const e of elements) {
      if (isStroke(e)) drawInk(ctx, { ...e, width: Math.min(Math.max(e.width * scale, LEAST), fine) / scale }, paper);
      else painter.draw(ctx, e, scale);
    }
  };
  paint(drawn);
  return { update: paint };
}
