/** What a stroke and an eraser make of a page: on the canvas of Notes and on the small sheets (Pad.svelte) alike. */
import { boxLines, cutStroke, editable, hit, inkElement, isStroke, pointsOf, removeElements, uid, type CanvasDocument, type CanvasElement, type Point } from "../notesCanvas";
import { strikes } from "./cut";
import type { Samples } from "./samples";
import type { Writing } from "./writing";

/** The element of a stroke that was just written. */
export const inkOf = ({ start: [x, y], stroke: { nib, width }, fine, at }: Writing, samples: Samples, layer: string, color: string): CanvasElement =>
  inkElement({ id: uid(), kind: nib === "band" ? "highlighter" : "pen", nib, layer, color, fill: "none", width, at }, [x, y, 1], samples, 1 / fine);
/** What a scribble strikes out. */
export const struckBy = (doc: CanvasDocument, { start: [x, y] }: Writing, samples: Samples) =>
  new Set(doc.elements.filter((e) => editable(e, doc) && (isStroke(e) ? strikes(samples, pointsOf(e), e.x - x, e.y - y) : e.kind === "box" && boxLines(e).some((side) => strikes(samples, side, -x, -y)))).map((e) => e.id));
/** The page once the eraser was at `p`: without the whole strokes it touches, or `precise`ly without what is under it. `cut`: what is left of one. */
export function erased(doc: CanvasDocument, p: Point, reach: number, precise: boolean, cut?: (from: CanvasElement, left: CanvasElement[]) => void): CanvasDocument {
  if (!precise) {
    const ids = new Set(doc.elements.filter((e) => editable(e, doc) && hit(e, p, reach, doc.elements)).map((e) => e.id));
    return ids.size ? removeElements(doc, ids) : doc;
  }
  let changed = false;
  const elements = doc.elements.flatMap((e) => {
    const left = !editable(e, doc) ? null : isStroke(e) ? cutStroke(e, p, reach) : e.kind === "box" && hit(e, p, reach, doc.elements) ? [] : null;
    changed ||= !!left;
    if (left) cut?.(e, left);
    return left ?? [e];
  });
  return changed ? { ...doc, elements } : doc;
}
