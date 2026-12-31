/**
 * Every formula of his pages, once, under his own headings, in the order they were written: the boxed ones, and of what was
 * read of his hand the lines that say an equation. What a heading is, is told from where it stands and the line under it.
 */
import { held, isFormula } from "../ink/boxes.ts";
import { parsed } from "../ink/formula.ts";
import { marksOf, readingLines, underlined } from "../ink/lines.ts";
import { heightOf, isLevel } from "../ink/marks.ts";
import type { Stroke } from "../ink/neater.ts";
import { bounds, type Bounds, type CanvasElement } from "../notesCanvas.ts";
import type { ExamPage } from "./pages.ts";

/** A piece of a page in his own ink: a formula, or the heading over those that follow. */
export type Piece = { page: ExamPage; elements: CanvasElement[]; at: Bounds; head: boolean };
type Found = Piece & { key: string; when: number };

/** A heading is no longer than this: in words and letters where it was read, else in heights of his hand. */
const WORDS = 6, LETTERS = 44, WIDE = 16;

const GREEK = /^\\(?:alpha|beta|gamma|delta|Delta|epsilon|theta|lambda|mu|nu|rho|sigma|Sigma|tau|phi|Phi|psi|omega|Omega|sin|cos|tan|ln|log)$/;
/** A number with its unit, as `4.20\,\mathrm{kg}` and `9.81m/s^{2}`: what is given or came out, not how. */
const UNIT = "(?:[kcmnMG]?(?:m|g|s|N|J|W|V|A|K|L|M|C|F|T|Pa|Hz|mol)|atm|min|h|rad|deg|°C|°F|\\\\%|%|\\^\\{?\\\\circ\\}?[CF]?)(?:\\^\\{?-?\\d\\}?)?";
const VALUE = new RegExp(`^-?[\\d.,]+(?:\\\\(?:times|cdot)10\\^\\{?-?\\d+\\}?)?(?:${UNIT}(?:(?:/|\\\\cdot)?${UNIT})*)?$`);
/**
 * An equation with something on either side and a letter in it: neither `= 4` nor `3 + 4 = 7`. That something has a value,
 * `m = 4.2 kg`, is no formula, however useful it was on its page.
 */
export function isEquation(latex: string): boolean {
  if (!/[a-zA-Z]/.test(latex.replace(/\\[a-zA-Z]+/g, (name) => (GREEK.test(name) ? "a" : "")))) return false;
  // Several values may stand in one line: `m = 4.2 kg, v = 3 m/s`.
  return parsed(latex).tex.replace(/\\mathrm\{([^{}]*)\}/g, "$1").replace(/\s/g, "").split(/,(?!\d)/).some((one) => {
    const [first, ...rest] = one.split("=");
    return !!first && rest.some(Boolean) && !(rest.length === 1 && (VALUE.test(first) || VALUE.test(rest[0])));
  });
}

/** The headings of a page with where each begins: a short line with a line under it, and the first one if it is short. */
function headingsOf(page: ExamPage, boxes: readonly Bounds[]): { top: number; elements: CanvasElement[] }[] {
  const marks = marksOf(page.elements), tall = heightOf(marks), under = new Map<Stroke, Stroke[]>();
  // A formula stands under its heading as a denominator under its bar, only not as close.
  for (const mark of marks) if (isLevel(mark)) { const over = underlined(mark, marks.filter((other) => other.t < mark.cy + 0.6 * tall)); if (over) under.set(mark, over); }
  const lines = readingLines(marks.filter((mark) => !under.has(mark))).sort((a, b) => a.t - b.t), has = new Map(page.elements.map((e) => [e.id, e]));
  const readOf = new Map(page.lines.flatMap((line) => line.strokes.map((id) => [id, line] as const)));
  return lines.flatMap((line, i) => {
    const read = readOf.get(line.of[0].id), rule = [...under].find(([, over]) => over.filter((mark) => line.of.includes(mark)).length > 0.5 * line.of.length)?.[0];
    if ((i && !rule) || boxes.some((box) => line.cx > box.x && line.cx < box.x + box.w && line.cy > box.y && line.cy < box.y + box.h)) return [];
    if (read ? read.latex !== null || !read.text || read.text.length > LETTERS || read.text.split(/\s+/).length > WORDS : line.w > WIDE * tall || isFormula(line.of)) return [];
    return [{ top: line.t, elements: [...line.of, ...(rule ? [rule] : [])].map((mark) => has.get(mark.id)!) }];
  });
}
function formulasOn(page: ExamPage): Found[] {
  const has = new Map(page.elements.map((e) => [e.id, e])), found: Found[] = [], taken = new Set<string>();
  const add = (elements: CanvasElement[], key: string) => {
    for (const { id } of elements) taken.add(id);
    found.push({ page, elements, at: bounds(elements)!, head: false, key, when: Math.max(...elements.map((e) => e.at ?? page.at)) });
  };
  const own = page.lines.filter((line) => line.latex !== null).map((line) => ({ latex: line.latex!, strokes: line.strokes.flatMap((id) => has.get(id) ?? []) }));
  for (const box of page.elements) if (box.kind === "box") {
    const elements = held(box, page.elements);
    if (!elements.length) continue;
    const ids = new Set(elements.map((e) => e.id)), read = own.filter(({ strokes }) => strokes.length && strokes.every((e) => ids.has(e.id)));
    const all = read.reduce((sum, { strokes }) => sum + strokes.length, 0) >= 0.8 * elements.filter((e) => e.kind === "pen").length;
    add(elements, all ? read.map(({ latex }) => parsed(latex).tex).join("\n") : elements.map((e) => e.ink ?? e.id).join("\n"));
  }
  for (const { latex, strokes } of own) if (strokes.length && isEquation(latex) && !strokes.some((e) => taken.has(e.id))) add(strokes, parsed(latex).tex);
  return inRows(found);
}
/** Down the page, and of those that stand beside each other the left one first. */
export function inRows<T extends { at: Bounds }>(all: T[]): T[] {
  const rows: T[][] = [];
  for (const one of all.sort((a, b) => a.at.y + a.at.h / 2 - b.at.y - b.at.h / 2)) {
    const row = rows.at(-1), { y, h } = row?.[0].at ?? { y: 0, h: 0 };
    if (row && one.at.y + one.at.h / 2 < y + h) row.push(one); else rows.push([one]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.at.x - b.at.x));
}
/** The pieces of the sheet, a heading before the first formula that stands under it. A formula he wrote again is there once: the later one. */
export function formulasOf(pages: readonly ExamPage[]): Piece[] {
  const all = pages.map((page) => ({ page, found: formulasOn(page) })), last = new Map<string, Found>();
  for (const { found } of all) for (const one of found) { const known = last.get(one.key); if (!known || one.when >= known.when) last.set(one.key, one); }
  return all.flatMap(({ page, found }) => {
    const kept = found.filter((one) => last.get(one.key) === one);
    if (!kept.length) return [];
    const heads = headingsOf(page, page.elements.filter((e) => e.kind === "box"));
    let over: (typeof heads)[number] | undefined;
    return kept.flatMap(({ key: _, when: __, ...one }): Piece[] => {
      const own = heads.filter((head) => head.top < one.at.y + 0.5 * one.at.h && !head.elements.some((e) => one.elements.includes(e))).at(-1);
      if (!own || own === over) return [one];
      over = own;
      return [{ page, elements: own.elements, at: bounds(own.elements)!, head: true }, one];
    });
  });
}
/** Whether there is any, which is told without looking for headings. */
export const anyFormula = (pages: readonly ExamPage[]) => pages.some((page) => page.elements.some((e) => e.kind === "box" && held(e, page.elements).length) || page.lines.some(({ latex }) => latex !== null && isEquation(latex)));
