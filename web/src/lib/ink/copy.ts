/**
 * A page once more as print: each line that was read, where he wrote it and in his order, and everything that is no writing as
 * he drew it. It says what stands on the page and nothing else: a line with an open sign waits until he settled it, and what
 * Rika wrote is not in it. Beside the page it stands as large as the page; for letter paper it is cut between its lines.
 */
import { bounds, isStroke, type Bounds, type CanvasElement } from "../notesCanvas.ts";
import { BRACKETS, bare, limited, parsed, type Part } from "./formula.ts";
import type { Shown } from "./hand.svelte.ts";
import { marksOf } from "./lines.ts";
import { heightOf, median } from "./marks.ts";

/** A line of print: words, or a formula as LaTeX. `foot`: the line its letters stand on, null for a formula set about its middle. */
export type CopyLine = { id: string; words: string; tex: string | null; l: number; r: number; t: number; b: number; foot: number | null };
export type Copy = { lines: CopyLine[]; /** What is no writing. */ drawn: CanvasElement[]; /** How large its print is, in the page's units. */ size: number };

/** The print stands this much higher than a sign of his hand, as drawn in the lab. */
const PRINT = 1.5;
/** `whole`: all of the page was read, or cannot be; until then ink without a reading may still become print, and waits. */
export function copyOf(elements: readonly CanvasElement[], shown: readonly Shown[], whole: boolean): Copy {
  const his = elements.filter((e) => !e.by), read = shown.filter(({ line }) => line.text.trim()), taken = new Set(read.flatMap(({ line }) => line.strokes));
  const tall = heightOf(marksOf(his.filter((e) => taken.has(e.id)))) || 20;
  const lines = read.filter(({ line }) => !line.unsure.length).map(({ line, strokes, room }): CopyLine => {
    const flat = line.latex === null || isFlat(parsed(line.latex).parts), feet = marksOf(strokes).filter((mark) => mark.h > 0.45 * tall).map((mark) => mark.b);
    return { id: line.strokes.join(" "), words: line.text, tex: line.latex, ...room, foot: flat && feet.length ? median(feet) : null };
  });
  return { lines: inOrder(lines), drawn: his.filter((e) => !taken.has(e.id) && (whole || !isStroke(e) || e.kind !== "pen")), size: tall * PRINT };
}
/** Whether a formula stands on one line, with no more than an exponent or an index on it. */
const isFlat = (parts: readonly Part[]): boolean => parts.every((part) => (part.kind === "sign" ? !/^\\(?:int|oint|sum|prod)$/.test(part.tex) : part.kind === "script" ? isFlat(part.base) && !limited(part.base) : part.kind === "accent" && isFlat(part.body)));
/** From the top down, and what stands side by side from left to right. */
export function inOrder<T extends { l: number; t: number; b: number }>(lines: readonly T[]): T[] {
  const rows: { t: number; b: number; of: T[] }[] = [];
  for (const line of [...lines].sort((a, b) => a.t + a.b - b.t - b.b)) {
    const row = rows.find(({ t, b }) => Math.min(b, line.b) - Math.max(t, line.t) > 0.5 * Math.min(b - t, line.b - line.t));
    if (row) { row.of.push(line); row.t = Math.min(row.t, line.t); row.b = Math.max(row.b, line.b); } else rows.push({ t: line.t, b: line.b, of: [line] });
  }
  return rows.flatMap(({ of }) => of.sort((a, b) => a.l - b.l));
}

/** Letter paper in points, the edge that stays white, and how large the print is on it at most and at least. */
export const LETTER = { w: 612, h: 792 }, EDGE = 60, LARGE = 13, SMALL = 8;
/** One sheet: its lines and drawings counted from its corner, in points. `at`: the part of the page the drawings on it are of. */
export type LetterPage = { lines: (Omit<CopyLine, "id" | "t" | "b" | "r"> & { y: number; w: number })[]; drawn: { elements: CanvasElement[]; from: Bounds; x: number; y: number; w: number; h: number } | null };
/** The copy on letter paper: as large as it fits its width, no larger than print is, and cut where nothing stands. */
export function onLetterPaper({ lines, drawn, size }: Copy): { pages: LetterPage[]; size: number } {
  const body = LETTER.h - 2 * EDGE, wide = LETTER.w - 2 * EDGE, drawings = apiece(drawn);
  const items = [...lines.map((line) => ({ l: line.l, t: line.t, b: line.b, r: line.r })), ...drawings.map((some) => { const { x, y, w, h } = bounds(some)!; return { l: x, t: y, r: x + w, b: y + h }; })];
  if (!items.length) return { pages: [], size };
  const left = Math.min(...items.map(({ l }) => l)), width = Math.max(...items.map(({ r }) => r)) - left, highest = Math.max(...items.map(({ t, b }) => b - t));
  const scale = Math.min(LARGE / size, wide / Math.max(1, width), body / Math.max(1, highest)), room = body / scale, pages: LetterPage[] = [];
  let rest = items.map((_, i) => i);
  while (rest.length) {
    const top = Math.min(...rest.map((i) => items[i].t)), over = rest.filter((i) => items[i].b > top + room + 0.01), end = over.length ? Math.min(...over.map((i) => items[i].t)) : Infinity, own = new Set(rest.filter((i) => items[i].t < end));
    const at = (x: number, y: number) => [EDGE + (x - left) * scale, EDGE + (y - top) * scale], some = drawings.filter((_, i) => own.has(lines.length + i)).flat(), from = bounds(some);
    pages.push({
      lines: lines.filter((_, i) => own.has(i)).map(({ words, tex, l, r, t, b, foot }) => { const [x, y] = at(l, foot ?? (t + b) / 2); return { words, tex, l: x, y, w: Math.max((r - l) * scale * 1.3, 40), foot: foot === null ? null : y }; }),
      drawn: from && { elements: some, from, x: at(from.x, from.y)[0], y: at(from.x, from.y)[1], w: from.w * scale, h: from.h * scale },
    });
    rest = rest.filter((i) => !own.has(i));
  }
  return { pages, size: Math.max(SMALL, size * scale) };
}
/** Drawings that hang together stay on one sheet. */
function apiece(elements: readonly CanvasElement[]): CanvasElement[][] {
  const out: { room: Bounds; of: CanvasElement[] }[] = [], near = 12;
  for (const e of elements) {
    const meets = out.filter(({ room }) => e.x < room.x + room.w + near && e.x + e.w > room.x - near && e.y < room.y + room.h + near && e.y + e.h > room.y - near), of = [...meets.flatMap((one) => one.of), e];
    for (const one of meets) out.splice(out.indexOf(one), 1);
    out.push({ room: bounds(of)!, of });
  }
  return out.map(({ of }) => of);
}

/** A formula for Typst (kitty/core/clean-copy.typ). */
export type Set = { s: string; as?: string } | { up: string } | { base: Set[]; sub: Set[]; sup: Set[] } | { top: Set[]; bottom: Set[] } | { root: Set[]; index: Set[] } | { mark: string; body: Set[] } | { rows: Set[][][] } | { open: string; close: string; body: Set[] };
/** `char`: the sign a command prints, and in which face (math/tex.ts). */
export function setFor(parts: readonly Part[], char: (tex: string) => { s: string; as?: string }): Set[] {
  const row = (some: readonly Part[]) => setFor(some, char), out: Set[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i], upright = (one?: Part) => (one?.kind === "sign" && /^\\mathrm\{(.)\}$/.exec(one.tex)?.[1]) || "";
    if (upright(part)) { let up = ""; for (; upright(parts[i]); i++) up += upright(parts[i]); i--; out.push({ up }); continue; }
    if (part.kind === "sign") {
      // A bracket with its other one holds what stands between, so it grows with it.
      const close = part.tex === "|" || part.tex === "\\|" ? "" : BRACKETS[part.tex], end = close && "([\\{\\langle".includes(part.tex) ? closed(parts, i, close) : -1;
      if (end < 0) { out.push(char(part.tex)); continue; }
      const last = parts[end], inside = { open: char(part.tex).s, close: char(close).s, body: row(parts.slice(i + 1, end)) };
      out.push(last.kind === "script" ? { base: [inside], sub: row(last.sub), sup: row(last.sup) } : inside);
      i = end;
    } else if (part.kind === "script") out.push({ base: row(part.base), sub: row(part.sub), sup: row(part.sup) });
    else if (part.kind === "over") out.push(part.bar ? { top: row(part.top), bottom: row(part.bottom) } : { rows: [[row(part.top)], [row(part.bottom)]] });
    else if (part.kind === "root") out.push({ root: row(part.body), index: row(part.index) });
    else if (part.kind === "accent") out.push({ mark: part.mark === "\\bar" && part.body.length > 1 ? "\\overline" : part.mark, body: row(part.body) });
    else out.push({ rows: part.rows.map((cells) => cells.map(row)) });
  }
  return out;
}
/** Where the bracket at `i` closes: a sign, or one with an exponent. */
function closed(parts: readonly Part[], i: number, close: string): number {
  const open = (parts[i] as { tex: string }).tex;
  for (let at = i + 1, deep = 1; at < parts.length; at++) {
    const part = parts[at], one = part.kind === "script" && part.base.length === 1 ? part.base[0] : part, tex = one.kind === "sign" ? bare(one.tex) : "";
    if (tex === open) deep++; else if (tex === close && !--deep) return at;
  }
  return -1;
}
