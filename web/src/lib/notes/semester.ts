/** The lines along the edge (Edge.svelte): which pages they are of, and where they stand. Pure. */

/** A page of `GET /api/notes/drawn`. */
export type DrawnPage = {
  id: number;
  title: string;
  subject_id: number | null;
  /** When the meeting began that it was made for. */
  meeting: string | null;
  revision: number;
  created_at: string;
  /** How much ink it has, in no unit. */
  ink: number;
  /** The picture that is kept of it: how it looked at that revision, on that paper. */
  picture: { revision: number; look: string } | null;
};
type Box = { x: number; y: number; w: number; h: number };

const DAY = 86_400_000, BREAK = 14, WITHOUT = 180;
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
/** The day the running semester began: the first class after the last two weeks or more without any. */
export function semesterFrom(classes: readonly number[], now: number): number {
  const days = [...new Set(classes.filter((at) => at <= now).map(midnight))].sort((a, b) => b - a);
  if (!days.length) return now - WITHOUT * DAY;
  let at = 0;
  // A day may have 23 hours or 25.
  while (at + 1 < days.length && Math.round((days[at] - days[at + 1]) / DAY) < BREAK) at++;
  return days[at];
}
export const dayOfPage = (page: Pick<DrawnPage, "meeting" | "created_at">) => Date.parse(page.meeting ?? page.created_at);
export const inSemester = (pages: readonly DrawnPage[], from: number) => pages.filter((page) => page.ink > 0 && dayOfPage(page) >= from).sort((a, b) => dayOfPage(a) - dayOfPage(b) || a.id - b.id);

/** How far apart the lines are, the first that still has room, and how high it stands. */
export type Rows = { gap: number; first: number; top: number };
const APART = 6, CLOSEST = 3, MARGIN = 24;
export function along(count: number, high: number): Rows {
  const room = high - 2 * MARGIN, gap = Math.max(CLOSEST, Math.min(APART, Math.floor(room / Math.max(1, count)))), fit = Math.min(count, Math.floor(room / gap));
  return { gap, first: count - fit, top: Math.round((high - fit * gap) / 2) };
}
export const lineAt = (y: number, { gap, first, top }: Rows, count: number) => Math.max(first, Math.min(count - 1, first + Math.round((y - top) / gap)));
/** 20 to 170 px, by how much ink a page has among the others. */
export function longOf(inks: readonly number[]): (ink: number) => number {
  const least = Math.min(...inks), most = Math.max(...inks);
  return (ink) => (most > least ? 20 + (150 * (ink - least)) / (most - least) : 170);
}
/** How far a line steps aside that is `away` lines from the one under the pen. */
export const parted = (away: number) => (away ? Math.sign(away) * 11 * Math.exp(-(Math.abs(away) - 1) / 3.2) : 0);

/** How wide the edge is, and how much of its middle is the bar's (Sidebar.svelte, `.line`). */
const EDGE = 8, MIDDLE = 60, NEAREST = 30;
/** Whether the pointer is where the lines come from; `middle`: how high the bar's short line stands. */
export const atEdge = (x: number, y: number, page: { left: number; top: number; bottom: number }, middle: number) =>
  x < page.left + EDGE && x >= (page.left < NEAREST ? -Infinity : page.left) && y >= page.top && y <= page.bottom && Math.abs(y - middle) > MIDDLE;

/** How high the bar's short line stands. */
const middle = () => { const line = document.querySelector(".shell > .line")?.getBoundingClientRect(); return line?.height ? line.top + line.height / 2 : innerHeight / 2; };
/** Whether a point of the window is on the edge of a drawing page that has pages to show. */
export function onPageEdge(x: number, y: number): boolean {
  const page = [...document.querySelectorAll("[data-page-edge]")].find((one) => one.getClientRects().length)?.getBoundingClientRect();
  return !!page && atEdge(x, y, page, middle());
}

/** The picture of a page: 1040 × 563 px of what stood on the screen at its own size, 1536 px wide. */
export const WIDE = 1040, HIGH = 563;
const SCREEN = 1536, AROUND = 60, NEAR = 400;
/** The part of a page its picture shows. `all`: with the slides beside its ink. More than two screens high, it is the beginning of the ink. */
export function frameOf(ink: Box, all: Box = ink): Box {
  const from = (at: number) => (at >= 0 && at < NEAR ? 0 : at - AROUND), least = (SCREEN * HIGH) / WIDE;
  const x = from(all.x), y = from(ink.y), w = Math.max(SCREEN, all.x + all.w + AROUND - x), h = Math.max(least, Math.min(2 * least, ink.y + ink.h + AROUND - y));
  if (w / h > WIDE / HIGH) return { x, y, w, h: (w * HIGH) / WIDE };
  const wide = (h * WIDE) / HIGH;
  return { x: x - (wide - w) / 2, y, w: wide, h };
}
