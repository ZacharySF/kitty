/**
 * Ink on written text. A handful of strokes written close together keeps to the word it was written at: it goes where that
 * word goes, through edits, moves and a page of another width. Ink under the text keeps to the end of the text instead.
 */
import type { Nib } from "./inks.ts";
import { hold } from "./held.ts";
import { boundsOf } from "./samples.ts";

/** A stroke from the group's corner on: where it begins, in px. */
export type PlacedStroke = { ink: string; nib: Nib; width: number; x: number; y: number };
export type InkGroup = { at: number; word: string; below?: true; strokes: PlacedStroke[] };
type Box = { x: number; y: number; w: number; h: number };

/** How close, in px, a stroke comes to a group to be part of it. */
const NEXT_TO = 28;

export const inkOf = (properties: Record<string, unknown>): InkGroup[] => (Array.isArray(properties.ink) ? (properties.ink as InkGroup[]) : []);

/** The word at `offset` of a text, or the nearest one before it. */
export function wordAt(text: string, offset: number): { at: number; word: string } {
  let found = { at: 0, word: "" };
  for (const match of text.matchAll(/\S+/g)) {
    if (match.index > offset && found.word) break;
    found = { at: match.index, word: match[0] };
  }
  return found;
}
/** Where a group's word is by now: the same word nearest to where it was. */
export function placeOf(text: string, { at, word }: Pick<InkGroup, "at" | "word">): number {
  if (!word) return 0;
  let best = -1;
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) if (best < 0 || Math.abs(i - at) < Math.abs(best - at)) best = i;
  return best >= 0 ? best : wordAt(text, Math.min(at, text.length)).at;
}
/** The box round a group's strokes, from its corner on. */
export function groupBox(strokes: PlacedStroke[]): Box {
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const stroke of strokes) {
    const box = strokeBox(stroke);
    x = Math.min(x, box.x); y = Math.min(y, box.y); right = Math.max(right, box.x + box.w); bottom = Math.max(bottom, box.y + box.h);
  }
  return { x, y, w: right - x, h: bottom - y };
}
export function strokeBox(stroke: PlacedStroke): Box {
  const { x, y, w, h } = boundsOf(hold(stroke.ink).samples), half = stroke.width / 2;
  return { x: stroke.x + x - half, y: stroke.y + y - half, w: w + stroke.width, h: h + stroke.width };
}
export const close = (a: Box, b: Box) => a.x < b.x + b.w + NEXT_TO && b.x < a.x + a.w + NEXT_TO && a.y < b.y + b.h + NEXT_TO && b.y < a.y + a.h + NEXT_TO;

/** A text is split at `at`: the ink at the words after it goes with them. */
export function splitInk(ink: InkGroup[], text: string, at: number): [InkGroup[], InkGroup[]] {
  const before: InkGroup[] = [], after: InkGroup[] = [];
  for (const group of ink) {
    const place = placeOf(text, group);
    if (group.below || place >= at) after.push({ ...group, at: Math.max(0, place - at) }); else before.push({ ...group, at: place });
  }
  return [before, after];
}
/** One text follows another in the same block. */
export function joinInk(first: InkGroup[], text: string, second: InkGroup[]): InkGroup[] {
  return [...first, ...second.map((group) => ({ ...group, at: group.at + text.length }))];
}
