import { marks } from "./marks";
import type { Bit, Laid, Piece } from "./bits";
import type { Page } from "./types";

/** Where the open piece is written: in the rows its drawing has, or right under the one before it while it has none. In points. */
export type Slot = {
  left: number;
  width: number;
  /** The base line of its first row and of its last one. */
  y: number;
  end: number;
  size: number;
  /** From one row to the next. */
  pitch: number;
  centred: boolean;
  /** How far the first row stands out to the left of the others. */
  hang: number;
  /** The typeface its plain letters have; empty for the usual one. */
  font: string;
  /** What stands before and after it in its rows. */
  lead: Piece[];
  tail: Piece[];
  /** Whether a space stands between `lead` and it. */
  spaced: boolean;
  /** The runs it takes the place of. */
  runs: number[];
  /** How many rows the drawing gives it; 0 before it is drawn. */
  rows: number;
  /** Where a bullet belongs that is not drawn yet. */
  bullet: number | null;
};

const CENTRED = new Set(["classic", "house", "office"]);
const body = (page: Page, laid: Laid) => laid.runs.filter((run) => Math.abs(run.size - page.type) < 0.3);

/** The distance between two rows of one paragraph. */
function pitchOf(page: Page, laid: Laid): number {
  const heights = [...new Set(body(page, laid).filter((run) => run.page === 0).map((run) => run.y))].sort((a, b) => a - b);
  return Math.min(page.type * 1.5, ...heights.slice(1).map((y, i) => y - heights[i]).filter((gap) => gap > page.type * 1.05));
}

export function slotOf(page: Page, laid: Laid, tops: number[], bit: Bit, drawn: number, before: number): Slot {
  const pitch = pitchOf(page, laid);
  const height = (run: number) => tops[laid.runs[run].page] + laid.runs[run].y;
  const right = page.size[0] - page.margin;
  const centred = CENTRED.has(page.look) && ["name", "headline", "contact"].includes(bit.kind);
  const inline = drawn < 0 && bit.kind === "contact" && before >= 0;
  const from = drawn >= 0 ? drawn : inline ? before : -1;
  if (from >= 0 && laid.on[from].length) {
    const runs = laid.on[from];
    const own = laid.runs[runs[0]];
    const first = own.pieces.findIndex((piece) => piece.bit === from);
    const last = laid.runs[runs.at(-1)!].pieces;
    const until = last.findLastIndex((piece) => piece.bit === from);
    const rows = [...new Set(runs.map(height))];
    // A second row says where the paragraph begins; the first may stand out to the left of it.
    const second = runs.find((run) => height(run) > rows[0] + 0.5);
    const left = second === undefined ? own.x : Math.min(laid.runs[second].x, right);
    return {
      left: centred ? page.margin : left, width: right - (centred ? page.margin : left), y: rows[0], end: rows.at(-1)!, size: own.pieces[Math.max(0, first)].size,
      pitch: rows.length > 1 ? (rows.at(-1)! - rows[0]) / (rows.length - 1) : pitch, centred, hang: centred ? 0 : left - own.x,
      font: inline ? "" : plainFont(bit, laid, from), lead: inline ? own.pieces.slice(0, until + 1) : own.pieces.slice(0, first), tail: last.slice(until + 1), spaced: inline || own.pieces[Math.max(0, first)].gap > 0,
      runs, rows: rows.length, bullet: null,
    };
  }
  const above = before >= 0 ? laid.on[before].at(-1) : undefined;
  const y = (above === undefined ? page.margin : height(above)) + (bit.kind === "line" ? page.pitch : pitch);
  const bullets = laid.runs.filter((run) => run.pieces[0].text === "•");
  const like = laid.bits.findIndex((one, i) => one.kind === bit.kind && laid.on[i].length);
  const bulleted = bit.kind === "line" || (bit.kind === "item" && bullets.length > 0);
  const mark = bullets[0]?.x ?? page.margin;
  const left = like >= 0 && bit.kind !== "item" ? laid.runs[laid.on[like][0]].x : bulleted ? mark + page.type : above === undefined ? page.margin : laid.runs[laid.on[before][0]].x;
  return { left, width: right - left, y, end: y, size: page.type, pitch, centred, hang: 0, font: "", lead: [], tail: [], spaced: false, runs: [], rows: 0, bullet: bulleted ? mark : null };
}

/** The typeface of the letters nobody made bold: a look sets some parts bold by itself. */
function plainFont(bit: Bit, laid: Laid, at: number): string {
  const own = laid.on[at].flatMap((run) => laid.runs[run].pieces.filter((piece) => piece.bit === at));
  return own.find((piece) => !marked(bit.text, piece.from))?.font ?? "";
}
/** Whether this printed letter is bold or italic in the files. */
function marked(text: string, letter: number): boolean {
  let at = 0;
  for (const part of marks(text)) {
    at += part.text.length;
    if (letter < at) return Boolean(part.b || part.i);
  }
  return false;
}
