/** The parts of his pages a problem may stand on, what is sent of one, and the problem that comes back with other numbers. */
import { api, type TaskRecord } from "../api";
import { heightOf, markOf, type Room } from "../ink/marks";
import { marksOf } from "../ink/lines";
import { nameOf } from "../ink/spot";
import { mathInline, renderTex, splitMath } from "../math/tex";
import { awaitImport, base64 } from "../notes/importFile";
import { bounds, isStroke, pointsOf, type CanvasElement } from "../notesCanvas";
import { inRows } from "./formulas";
import type { ExamPage, ReadLine } from "./pages";

type Line = { n: number; read: ReadLine; room: Room };
/** Some lines of a page with all the ink there. `spot`: the name of that ink. */
export type Part = { page: ExamPage; spot: string; lines: Line[]; elements: CanvasElement[]; room: Room; tall: number };
export type Problem = { text: string; given: Record<string, { text: string; changed: boolean }>; results: { text: string; line: number | null }[]; of: number };

/** One picture holds this much of a page: heights of his hand from its first line to its last, and lines. */
const LONG = 36, LINES = 40;
/** Numbers, and one that says more than the 2 of a square or the 0 of a beginning. */
const NUMBER = /\d+(?:\.\d+)?/g, WORTH = /\d\.?\d/;

/** What can be asked about: parts with a few numbers and a result. A problem that goes on from one part to the next is missed. */
export function partsOf(page: ExamPage): Part[] {
  const has = new Map(page.elements.map((e) => [e.id, e])), tall = heightOf(marksOf(page.elements));
  const lines = inRows(page.lines.flatMap((read) => {
    const strokes = read.strokes.flatMap((id) => has.get(id) ?? []);
    if (!strokes.length || !(read.latex ?? read.text)) return [];
    const { l, t, r, b } = markOf(marksOf(strokes).flatMap((mark) => mark.line));
    return [{ read, room: { l, t, r, b }, at: { x: l, y: t, w: r - l, h: b - t } }];
  }));
  const groups: (typeof lines)[] = [];
  for (const line of lines) { const own = groups.at(-1); if (own && own.length < LINES && line.room.b - own[0].room.t < LONG * tall) own.push(line); else groups.push([line]); }
  return groups.flatMap((own): Part[] => {
    const said = own.map(({ read }) => read.latex ?? read.text);
    if (!said.some((one) => one.includes("=") && WORTH.test(one)) || said.join(" ").match(NUMBER)!.length < 3) return [];
    const [t, b] = [Math.min(...own.map(({ room }) => room.t)) - 0.4 * tall, Math.max(...own.map(({ room }) => room.b)) + 0.4 * tall];
    const elements = page.elements.filter((e) => isStroke(e) && e.y + e.h / 2 > t && e.y + e.h / 2 < b), at = bounds(elements)!, room = { l: at.x, t: at.y, r: at.x + at.w, b: at.y + at.h };
    return [{ page, elements, room, tall, lines: own.map(({ read, room }, i) => ({ n: i + 1, read, room })), spot: nameOf({ room, elements, slide: null, reading: "", formula: null }) }];
  });
}
/** Those that may still have a problem: not yet asked about, or known to have one. */
export const openParts = (pages: readonly ExamPage[]) => pages.flatMap(partsOf).filter(({ page, spot }) => page.asked[spot] !== 0);

/** Room before the first sign for its number, how wide and high a picture gets, and how high a small letter is drawn, in px. */
const EDGE = 56, WIDE = 1500, HIGH = 1540, LETTER = 38;
/** White lines on black, a blue number before each line, and nothing else of the page. */
function pictureOf({ elements, lines, room: { l, t, r, b }, tall }: Part): Promise<Blob> {
  const scale = Math.min(LETTER / Math.max(1, tall), (WIDE - EDGE - 20) / Math.max(1, r - l), (HIGH - 40) / Math.max(1, b - t)), canvas = document.createElement("canvas"), pen = canvas.getContext("2d", { alpha: false })!;
  Object.assign(canvas, { width: Math.ceil((r - l) * scale + EDGE + 20), height: Math.ceil((b - t) * scale + 40) });
  pen.fillRect(0, 0, canvas.width, canvas.height);
  Object.assign(pen, { lineCap: "round", lineJoin: "round", lineWidth: 2.6, strokeStyle: "#fff", fillStyle: "#77aaff", font: "20px sans-serif", textBaseline: "middle", textAlign: "right" });
  const at = (x: number, y: number) => [EDGE + (x - l) * scale, 20 + (y - t) * scale] as const;
  pen.beginPath();
  for (const e of elements) if (e.kind === "pen") pointsOf(e).forEach(([x, y], i, all) => { const [px, py] = at(x + e.x, y + e.y); if (!i) pen.moveTo(px, py); if (i || all.length === 1) pen.lineTo(px, py); });
  pen.stroke();
  for (const { n, room } of lines) { const [x, y] = at(room.l, (room.t + room.b) / 2); pen.fillText(`${n}`, x - 10, y); }
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("No picture"))), "image/png"));
}
/** A problem of this part with other numbers, others for every `turn`; null where there is none. Its error is a line to show. */
export async function ask(part: Part, turn: number): Promise<Problem | null> {
  const lines = part.lines.map(({ n, read: { text, latex } }) => ({ n, text, latex })), picture = await base64(await pictureOf(part));
  const { problem } = await awaitImport<{ problem: Problem | null }>(await api<{ task: TaskRecord }>("/rika/hand/problem", { page: part.page.id, spot: part.spot, picture, lines, turn }), 250);
  part.page.asked[part.spot] = problem?.of ?? 0;
  return problem;
}

const PUT_IN = /\{([A-Za-z][A-Za-z0-9_]*)\}/g;
/** The problem in print: what is given stands in its place, a number that is new in lavender. */
export function printed({ text, given }: Problem): string {
  const marks: string[] = [];
  return splitMath(text).map(({ kind, value }) => {
    if (kind !== "text") return renderTex(value.replace(PUT_IN, (whole, name) => { const one = given[name]; return one ? (one.changed ? `\\textcolor{#beafea}{${inTex(one.text)}}` : inTex(one.text)) : whole; }), false);
    // A sign no text has keeps the place until the words are set.
    const kept = value.replace(PUT_IN, (whole, name) => { const one = given[name]; if (!one) return whole; const set = mathInline(one.text); marks.push(one.changed ? `<b>${set}</b>` : set); return `\uE000${marks.length - 1}\uE001`; });
    return mathInline(kept).replace(/\uE000(\d+)\uE001/g, (_, i) => marks[Number(i)]);
  }).join("");
}
const inTex = (text: string) => splitMath(text).map(({ kind, value }) => (kind === "text" ? value.replace(/[^\d.+\-]+/g, (unit) => `\\text{${unit}}`) : value)).join("");

/** Where each result stands: level with the line of his page it answers, and none on another. `scale`: of his page. */
export function levels(results: Problem["results"], part: Part, scale: number, apart: number): number[] {
  let low = -Infinity;
  return results.map(({ line }) => {
    const own = part.lines.find(({ n }) => n === line), y = own ? ((own.room.t + own.room.b) / 2 - part.room.t) * scale : low + apart;
    return (low = Math.max(y === -Infinity ? 0 : y, low + apart));
  });
}
