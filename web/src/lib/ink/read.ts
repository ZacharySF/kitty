/**
 * Gives lines of handwriting to be read and makes of the answer what is kept of them. Only their ink goes out: white lines on
 * black, a number before each. Two readers of a formula are set against each other here, sign by sign.
 */
import { api, ApiError, type TaskRecord } from "../api";
import { awaitImport, base64 } from "../notes/importFile";
import { isFormula } from "./boxes";
import { doubts, parsed, settled as settle, spoken, type Doubt } from "./formula";
import type { WrittenLine } from "./lines";
import { heightOf } from "./marks";
import type { Stroke } from "./neater";
import { placesOf, strokesAt } from "./places";
import { knownAs, shapeOf, type Settled } from "./shape";

/** A sign he has to settle: where it stands in the LaTeX, what it can be, and its strokes. */
export type Unsure = Doubt & { strokes: string[] };
/** What a line says; `latex` is null for words, `text` empty where nothing is written. */
export type Said = { strokes: string[]; text: string; latex: string | null; unsure: Unsure[] };
/** A reading as rika-server keeps it (server/src/notes/hand.rs). */
export type Line = Said & { id: number };
/** A line under a date, and the entry it made; `start`: when that is now, a day or an instant. */
export type Dated = { stroke: string; kind: "event" | "task"; item: string; start: string };
export type Kept = { on: boolean; done: boolean; lines: Line[]; dates: Dated[]; signs: Settled[] };

/** Lines in one picture, and its size: more would be made smaller by the reader. */
export const MOST = 12;
const WIDE = 1400, HIGH = 1560, EDGE = 70, BETWEEN = 26;
/** How high a small letter is drawn at least, and a line at most. */
const LETTER = 40, TALLEST = 210;

type Row = { line: WrittenLine; scale: number; top: number };
/** Where the lines go in one picture; those that do not fit wait for the next. */
export function laidOut(lines: readonly WrittenLine[]): { rows: Row[]; width: number; height: number } {
  const rows: Row[] = [];
  let top = BETWEEN, width = 0;
  for (const line of lines.slice(0, MOST)) {
    const scale = Math.min(LETTER / Math.max(1e-6, heightOf(line.of)), (WIDE - EDGE - 20) / Math.max(1, line.w), TALLEST / Math.max(1, line.h)), high = line.h * scale;
    if (rows.length && top + high + BETWEEN > HIGH) break;
    rows.push({ line, scale, top });
    top += high + BETWEEN;
    width = Math.max(width, EDGE + line.w * scale + 20);
  }
  return { rows, width: Math.ceil(width), height: Math.ceil(top) };
}
function pictureOf({ rows, width, height }: ReturnType<typeof laidOut>): Promise<Blob> {
  const canvas = document.createElement("canvas"), pen = canvas.getContext("2d", { alpha: false })!;
  Object.assign(canvas, { width, height });
  pen.fillRect(0, 0, width, height);
  pen.lineCap = pen.lineJoin = "round";
  pen.lineWidth = 3;
  pen.strokeStyle = "#fff";
  pen.fillStyle = "#77aaff";
  pen.font = "22px sans-serif";
  pen.textBaseline = "middle";
  rows.forEach(({ line, scale, top }, i) => {
    pen.fillText(`${i + 1}`, 12, top + (line.h * scale) / 2);
    pen.beginPath();
    for (const stroke of line.of) stroke.line.forEach(([x, y], n) => {
      const [px, py] = [EDGE + (x - line.l) * scale, top + (y - line.t) * scale];
      if (!n) pen.moveTo(px, py);
      // A dot is a line to itself.
      if (n || stroke.line.length === 1) pen.lineTo(px, py);
    });
    pen.stroke();
  });
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("No picture"))), "image/png"));
}

/** Two readings of one line as one: what they differ in stays open, unless he settled a sign like it before. */
export function agreed(readings: readonly string[], line: readonly Stroke[], signs: readonly Settled[]): Said {
  const one = parsed(readings[0]), strokes = line.map((stroke) => stroke.id);
  const open = readings.length > 1 ? doubts(one, parsed(readings[1])) : [];
  if (!open.length) return { strokes, text: spoken(one.parts), latex: one.tex, unsure: [] };
  const placed = placesOf(one.parts, [...line]);
  // A sign that stands nowhere on the page cannot be asked about.
  const unsure = open.map((doubt): Unsure => ({ ...doubt, strokes: strokesAt(placed, doubt.at, doubt.to).map((stroke) => stroke.id) })).filter((doubt) => doubt.strokes.length);
  return known({ strokes, text: "", latex: one.tex, unsure }, new Map(line.map((stroke) => [stroke.id, stroke])), signs);
}
/** The line with every sign settled that he settled one like before. */
export function known<T extends Said>(said: T, strokes: ReadonlyMap<string, Stroke>, signs: readonly Settled[]): T {
  let now = said;
  for (const doubt of said.unsure) {
    const chosen = knownAs(shapeOf(doubt.strokes.flatMap((id) => strokes.get(id) ?? [])), doubt.choices, signs), at = now.unsure.find((one) => one.strokes === doubt.strokes);
    if (chosen !== null && at) now = choose(now, at, chosen);
  }
  return { ...now, text: spoken(parsed(now.latex ?? "").parts) };
}
/** The line with `doubt` settled for good. */
export function choose<T extends Said>(said: T, doubt: Unsure, chosen: string): T {
  const others = said.unsure.filter((one) => one !== doubt);
  const { tex, others: left } = chosen === doubt.choices[1] ? settle(said.latex!, doubt, others) : { tex: said.latex!, others };
  return { ...said, latex: tex, text: spoken(parsed(tex).parts), unsure: left as Unsure[] };
}

type Answer = { lines: { n: number; text: string; readings: string[] }[] };
/** Nothing is asked before this: the last answer did not come, or there was none to be had. */
let rests = 0, failed = 0;
export const resting = () => Date.now() < rests;
/**
 * Reads as many of `lines` as one picture holds; null when nobody could read them now. Whatever fails, he hears nothing of it.
 * `quiet`: a page nobody looks at, which what he writes now need not wait for.
 */
export async function readLines(lines: readonly WrittenLine[], signs: () => readonly Settled[], quiet = false): Promise<{ line: WrittenLine; said: Said }[] | null> {
  if (resting() || !lines.length) return null;
  const picture = laidOut(lines);
  try {
    const data = await base64(await pictureOf(picture)), asked = picture.rows.map(({ line }, i) => ({ n: i + 1, formula: isFormula(line.of) }));
    const { lines: answers } = await awaitImport<Answer>(await api<{ task: TaskRecord }>("/rika/hand/read", { picture: data, lines: asked, quiet }), 120);
    failed = 0;
    return picture.rows.map(({ line }, i) => {
      const { text = "", readings = [] } = answers.find((one) => one.n === i + 1) ?? {};
      return { line, said: readings.length ? agreed(readings, line.of, signs()) : { strokes: line.of.map((stroke) => stroke.id), text, latex: null, unsure: [] } };
    });
  } catch (cause) {
    // Another window is reading: soon again. Everything else waits longer each time.
    rests = Date.now() + (cause instanceof ApiError && cause.status === 409 ? 4000 : Math.min(30, 2 ** failed++) * 60_000);
    return null;
  }
}
