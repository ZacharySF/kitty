/**
 * What is read of the handwriting on the open page, and what follows from it: when something is read, the print over a formula
 * he points at, the signs left open, the words that were looked for, and a line under a date that becomes an entry. While
 * Settings → Rika → Handwriting is off there is nothing of it. Notes.svelte owns the page; HandLayer.svelte draws what stands
 * over it.
 */
import { api } from "../api";
import { addDays, wallParts } from "../calendar/dates";
import type { QuickPlan } from "../calendar/quickAdd";
import { Records } from "../calendar/records.svelte";
import { still } from "../motion";
import { bounds, isStroke, type Bounds, type CanvasDocument, type CanvasElement } from "../notesCanvas";
import { entryOver, type Entry } from "./handDate";
import { lookedFor, marksOf, underlined, unread } from "./lines";
import type { Room } from "./marks";
import type { Stroke } from "./neater";
import { choose, known, readLines, type Dated, type Kept, type Line, type Said, type Unsure } from "./read";
import { shapeOf, type Settled } from "./shape";
import type { HandHit } from "./sought.svelte";

/** What it needs of the page it is on. */
export type Page = {
  id: () => number;
  doc: () => CanvasDocument;
  /** What is in sight, in the page's units. */
  sight: () => Room;
  /** The pen is down, or something is being moved. */
  busy: () => boolean;
  revision: () => number;
  save: () => Promise<void>;
  /** Draws these again, or everything. */
  again: (what: readonly CanvasElement[] | "all") => void;
  /** Gives a stroke another colour, as if it had been written in it. */
  colour: (stroke: string, colour: string) => void;
  /** Lets a formula bend into print, if nothing else shows. */
  wink: (line: Shown) => void;
};
/** A reading whose ink is on the page as it was read, with where that is now. */
export type Shown = { line: Line; strokes: CanvasElement[]; room: Room };
/** The day an entry stands on, as it comes in at the edge. */
export type Peek = { day: string; records: Records; item: string; zone: string };

export const LAVENDER = "#beafea";
/** The pen rests this long before what is new is read, and this long before all of the page is. */
const RESTS = 1000, LATER = 12_000;
/** A pen above the page is not asking while it writes. */
const WRITES = 1200;
const FADES = 160, COMES = 2000;
/** The other words are this bright, and his hand under its print. */
const DIM = 0.25, UNDER = 0.16;

const roomOf = ({ x, y, w, h }: Bounds): Room => ({ l: x, t: y, r: x + w, b: y + h });
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const inkIn = (e: CanvasElement) => e.ink ?? e.points;

export class Hand {
  on = $state(false);
  /** The page whose readings are here. */
  of = $state(0);
  lines = $state.raw<Line[]>([]);
  dates = $state.raw<Dated[]>([]);
  /** All of the page was read; and nobody can read now. */
  whole = $state(false);
  stuck = $state(false);
  /** The sign he is choosing. */
  asked = $state.raw<Unsure | null>(null);
  /** The prints over the page; one that goes fades first. */
  prints = $state.raw<{ of: Shown; on: boolean }[]>([]);
  /** What was looked for, bright; `typed`: only for as long as it stands in the field. */
  lit = $state.raw<{ strokes: Set<string>; typed: boolean } | null>(null);
  peek = $state.raw<Peek | null>(null);
  #signs: Settled[] = [];
  /** Strokes that are no writing. */
  #none = new Set<string>();
  /** The ink each stroke had when it was read. */
  #inks = new Map<string, unknown>();
  readonly #page: Page;
  constructor(page: Page) { this.#page = page; }

  /** What was read and still holds. */
  shown = $derived.by((): Shown[] => {
    if (!this.on || !this.lines.length || this.of !== this.#page.id()) return [];
    const has = new Map(this.#page.doc().elements.map((e) => [e.id, e]));
    return this.lines.flatMap((line) => {
      const strokes = line.strokes.flatMap((id) => has.get(id) ?? []), box = bounds(strokes);
      return box && strokes.length === line.strokes.length && strokes.every((e) => inkIn(e) === this.#inks.get(e.id)) ? [{ line, strokes, room: roomOf(box) }] : [];
    });
  });
  /** What can be seen of the page is what is read. */
  #visible(): CanvasElement[] {
    const { layers, elements } = this.#page.doc(), hidden = new Set(layers.flatMap((layer) => (layer.visible ? [] : [layer.id])));
    return hidden.size ? elements.filter((e) => !hidden.has(e.layer)) : elements;
  }

  // ── The page ────────────────────────────────────────────────────────────
  /** Another page is open, or the switch was turned. */
  async open() {
    const page = this.#page.id();
    this.close();
    if (!page) return;
    let kept: Kept;
    try { kept = await api<Kept>(`/notes/pages/${page}/hand`); } catch { return; }
    if (page !== this.#page.id()) return;
    this.on = kept.on;
    this.#signs = kept.signs;
    this.dates = kept.dates;
    this.#take(kept.lines);
    this.of = page;
    this.whole = kept.done;
    if (kept.on && !kept.done) this.#later();
  }
  close() {
    clearTimeout(this.#timer);
    clearTimeout(this.#leaving);
    this.of = 0;
    this.on = this.whole = this.stuck = false;
    this.lines = [];
    this.dates = [];
    this.prints = [];
    this.#fades.clear();
    this.#inks.clear();
    this.#none.clear();
    this.#made.clear();
    this.asked = this.lit = this.peek = this.#under = null;
    this.#over = null;
    this.#turn++;
  }
  /** `lines` are the page's readings now; the ink they were read from is the page's. */
  #take(lines: Line[]) {
    const doc = new Map(this.#page.doc().elements.map((e) => [e.id, e]));
    for (const { strokes } of lines) for (const id of strokes) if (!this.#inks.has(id)) this.#inks.set(id, inkIn(doc.get(id) ?? ({} as CanvasElement)));
    this.lines = lines;
  }

  // ── Reading ─────────────────────────────────────────────────────────────
  #timer: ReturnType<typeof setTimeout> | undefined;
  #reading = false;
  /** Counts what he wrote: an answer to something older shows no moment. */
  #turn = 0;
  #wrote = 0;
  /** A stroke has joined the page, or left it. */
  wrote(stroke?: CanvasElement) {
    if (!this.on) return;
    this.#turn++;
    this.whole = false;
    this.#wrote = performance.now();
    if (stroke?.kind === "pen" && this.#mayDate(stroke)) { this.#under = stroke.id; void this.#date(); }
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#read(false), RESTS);
  }
  #later() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#read(true), LATER);
  }
  /** Reads all that is left of the page now, not when he rests. */
  all() { if (!this.whole) void this.#read(true); }
  /** Reads what is new: what is in sight, and after a longer rest all of the page. */
  async #read(all: boolean) {
    clearTimeout(this.#timer);
    if (!this.on || this.#reading || document.hidden) return;
    if (this.#page.busy()) { this.#timer = setTimeout(() => void this.#read(all), RESTS); return; }
    const page = this.#page.id(), turn = this.#turn, when = this.#times();
    const lines = unread(this.#visible(), this.shown.map(({ line }) => line), { sight: all ? undefined : this.#page.sight(), none: this.#none });
    if (!lines.length) {
      if (all) { this.whole = true; void this.#keep(page, [], true); } else this.#later();
      return;
    }
    const last = (line: { of: Stroke[] }) => Math.max(...line.of.map(({ id }) => when.get(id) ?? 0));
    lines.sort((a, b) => last(b) - last(a));
    this.#reading = true;
    const inks = this.#inksOf(lines.flatMap((line) => line.of)), answers = await readLines(lines, () => this.#signs);
    this.#reading = false;
    if (page !== this.#page.id() || !this.on) return;
    clearTimeout(this.#timer);
    this.stuck = !answers;
    if (!answers) return this.#later();
    // What was erased or changed meanwhile was not read.
    const now = this.#inksOf(lines.flatMap((line) => line.of)), kept = answers.filter(({ line }) => line.of.every(({ id }) => now.has(id) && now.get(id) === inks.get(id))).map(({ said }) => said);
    for (const { strokes } of kept) for (const id of strokes) this.#inks.set(id, inks.get(id));
    const own = new Set(kept.flatMap(({ strokes }) => strokes));
    this.lines = [...this.lines.filter((line) => !line.strokes.some((id) => own.has(id))), ...kept.map((said) => ({ ...said, id: 0 }))];
    this.#keeping = this.#keep(page, kept, false);
    void this.#date();
    if (turn === this.#turn && !still()) {
      const last = kept.find(({ latex }) => latex), shown = last && this.shown.find(({ line }) => line.strokes === last.strokes);
      if (shown) this.#page.wink(shown);
    }
    // What he wrote meanwhile waits for him to rest again.
    if (turn === this.#turn) void this.#read(all); else this.#timer = setTimeout(() => void this.#read(false), RESTS);
  }
  #times = () => new Map(this.#page.doc().elements.map((e) => [e.id, e.at ?? 0]));
  #inksOf(strokes: readonly Stroke[]) {
    const own = new Set(strokes.map(({ id }) => id));
    return new Map(this.#page.doc().elements.flatMap((e) => (own.has(e.id) ? [[e.id, inkIn(e)] as const] : [])));
  }
  #keeping: Promise<void> = Promise.resolve();
  /** The readings go to the server, once the ink they are of is there. `all`: nothing is left to read. */
  async #keep(page: number, lines: Said[], all: boolean) {
    try {
      await this.#page.save();
      if (page !== this.#page.id()) return;
      const kept = await api<{ lines: Line[] }>(`/notes/pages/${page}/hand`, { lines, revision: all ? this.#page.revision() : null });
      // Read again meanwhile: those come with their own answer.
      if (page === this.#page.id() && lines.length) this.#take([...kept.lines, ...this.lines.filter((line) => !line.id && !kept.lines.some((one) => one.strokes.some((id) => line.strokes.includes(id))))]);
    } catch { /* It is read again when the page is opened next. */ }
  }

  // ── Pointing at it ──────────────────────────────────────────────────────
  #over: Shown | null = null;
  #fades = new Map<string, { strokes: CanvasElement[]; much: number; from: number; to: number; began: number }>();
  /** The pen in the air or the mouse is at `at` on the page; null: gone, or it writes. */
  point(at: readonly number[] | null) {
    if (!this.on) return;
    if (at && performance.now() - this.#wrote < WRITES) at = null;
    const found = at && this.shown.find(({ line, room }) => line.latex && at[0] > room.l - 16 && at[0] < room.r + 16 && at[1] > room.t - 12 && at[1] < room.b + 12) || null;
    if (found?.line !== this.#over?.line) {
      if (this.#over) this.#fade(this.#over, 0);
      if (found) this.#fade(found, 1);
      this.#over = found;
    }
    const dated = at && this.#dateAt(at) || null;
    if (dated && dated.stroke !== this.#pointed) void this.#show(dated);
    this.#pointed = dated?.stroke ?? "";
  }
  #pointed = "";
  #fade(shown: Shown, to: 0 | 1) {
    const key = shown.line.strokes.join(" "), was = this.#fades.get(key)?.much ?? 0;
    this.#fades.set(key, { strokes: shown.strokes, much: still() ? to : was, from: was, to, began: performance.now() });
    this.prints = [...this.prints.filter(({ of }) => of.line.strokes.join(" ") !== key), { of: shown, on: !!to }];
    this.#page.again(shown.strokes);
    this.#step();
  }
  #frame = 0;
  #step() {
    this.#frame ||= requestAnimationFrame(() => {
      this.#frame = 0;
      for (const [key, one] of this.#fades) {
        const u = still() ? 1 : Math.min(1, (performance.now() - one.began) / FADES);
        one.much = one.from + (one.to - one.from) * (1 - (1 - u) ** 3);
        this.#page.again(one.strokes);
        if (u < 1) continue;
        if (!one.to) { this.#fades.delete(key); this.prints = this.prints.filter(({ of }) => of.line.strokes.join(" ") !== key); }
        else one.from = 1;
      }
      if ([...this.#fades.values()].some((one) => one.much !== one.to)) this.#step();
    });
  }
  /** How strongly an element is drawn. */
  shade(e: CanvasElement): number {
    if (this.lit) return this.lit.strokes.has(e.id) ? 1 : DIM;
    for (const { strokes, much } of this.#fades.values()) if (much && strokes.some((own) => own.id === e.id)) return 1 - (1 - UNDER) * much;
    return 1;
  }

  // ── What was looked for ─────────────────────────────────────────────────
  /** Shows the words on this page: bright, the rest dim. Answers with where they are. */
  light(hit: HandHit, words: string, typed: boolean): Room | null {
    const shown = this.shown.find(({ line }) => line.id === hit.line) ?? this.shown.find(({ line }) => line.text === hit.text);
    if (!shown) return null;
    const own = new Set(shown.line.strokes), marks = marksOf(shown.strokes), found = shown.line.latex ? marks : lookedFor(marks, shown.line.text, words), strokes = new Set(found.map(({ id }) => id));
    this.lit = { strokes: strokes.size ? strokes : own, typed };
    this.#page.again("all");
    const { l, t, r, b } = roomOf(bounds(shown.strokes.filter((e) => this.lit!.strokes.has(e.id)))!);
    return { l, t, r, b };
  }
  unlight(typed = false) {
    if (!this.lit || (typed && !this.lit.typed)) return;
    this.lit = null;
    this.#page.again("all");
  }

  // ── A sign it cannot tell ───────────────────────────────────────────────
  /** He chose: that sign is settled for good, and those written like it between the same two. */
  async choose(shown: Shown, doubt: Unsure, chosen: string) {
    this.asked = null;
    await this.#keeping;
    const line = this.lines.find((one) => one.strokes.join(" ") === shown.line.strokes.join(" ")), own = line?.unsure.find((one) => one.strokes.join(" ") === doubt.strokes.join(" "));
    if (!line || !own) return;
    const strokes = new Map(marksOf(this.#page.doc().elements).map((mark) => [mark.id, mark])), shape = shapeOf(own.strokes.flatMap((id) => strokes.get(id) ?? []));
    const sign: Settled = { shape, choices: [...own.choices], chosen };
    this.#signs = [sign, ...this.#signs];
    const before = this.lines;
    this.lines = before.map((one) => known(one === line ? choose(one, own, chosen) : one, strokes, one.unsure.length ? this.#signs : []));
    const page = this.#page.id();
    for (const [i, one] of this.lines.entries()) if (one.unsure.length !== before[i].unsure.length) {
      // The sign is kept once, with the line it was chosen on.
      const body = { id: one.id, latex: one.latex, text: one.text, unsure: one.unsure, sign: { ...sign, shape: before[i] === line ? shape : "" } };
      await api(`/notes/pages/${page}/hand/settle`, body).catch(() => { /* Read anew meanwhile: then it is asked again. */ });
    }
  }

  // ── A date is a date ────────────────────────────────────────────────────
  /** A line drawn under words that are still being read. */
  #under: string | null = null;
  /** The entries made on this page since it was opened: with an Undo each goes, and with a Redo it comes back. */
  #made = new Map<string, { entry: Entry; undo: number | null }>();
  #acts: Promise<unknown> = Promise.resolve();
  #leaving: ReturnType<typeof setTimeout> | undefined;
  /** What stands around a line that may lie under words. */
  #around = ({ x, y, w }: CanvasElement) => marksOf(this.#visible().filter((e) => e.x < x + w + 200 && e.x + e.w > x - 200 && e.y < y + 300 && e.y + e.h > y - 300));
  #mayDate(stroke: CanvasElement): boolean {
    if (stroke.w < 30 || stroke.w < 3 * stroke.h) return false;
    const marks = this.#around(stroke), own = marks.find(({ id }) => id === stroke.id);
    return !!own && !!underlined(own, marks);
  }
  /** Once the words over the line are read: if they name a day, they are an entry. */
  async #date() {
    const id = this.#under;
    if (!id) return;
    const stroke = this.#visible().find((e) => e.id === id), marks = stroke ? this.#around(stroke) : [], own = marks.find((mark) => mark.id === id), over = own && underlined(own, marks);
    if (!own || !over) { this.#under = null; return; }
    const above = new Set(over.map((mark) => mark.id)), held = this.shown.filter(({ line }) => line.strokes.some((stroke) => above.has(stroke)));
    // Some of it is not read yet.
    if (over.some((mark) => !held.some(({ line }) => line.strokes.includes(mark.id)))) return;
    this.#under = null;
    const words = held.reduce<Shown | null>((most, one) => (!most || one.line.strokes.filter((stroke) => above.has(stroke)).length > most.line.strokes.filter((stroke) => above.has(stroke)).length ? one : most), null);
    // Underlined twice it is still one entry.
    const already = this.dates.some(({ stroke }) => { const line = marks.find((mark) => mark.id === stroke); return line && underlined(line, marks)?.some((mark) => above.has(mark.id)); });
    if (!words || words.line.latex || already) return;
    const zone = deviceZone(), entry = entryOver(own, marksOf(words.strokes), words.line.text, wallParts(new Date().toISOString(), zone).date);
    if (entry) await this.#enter(id, entry);
  }
  #enter(stroke: string, entry: Entry) {
    return this.#inTurn(async () => {
      const page = this.#page.id(), zone = deviceZone(), records = recordsOf(entry.plan.day, zone);
      await records.load();
      const saved = await records.add(entry.plan, entry.event) as { id?: string; undo_id?: number } | undefined;
      if (!saved?.id || page !== this.#page.id()) return;
      const undo = saved.undo_id ?? null;
      this.#made.set(stroke, { entry, undo });
      if (!this.#has(stroke)) return this.#takeBack(stroke);
      const { dates } = await api<{ dates: Dated[] }>(`/notes/pages/${page}/hand/date`, { stroke, kind: entry.event ? "event" : "task", item: saved.id });
      if (page !== this.#page.id()) return;
      this.dates = dates;
      while (this.#page.busy()) await new Promise((next) => setTimeout(next, 120));
      if (page !== this.#page.id() || !this.#has(stroke)) return;
      this.#page.colour(stroke, LAVENDER);
      this.#come({ day: entry.plan.day, records, item: saved.id, zone });
    });
  }
  #inTurn(work: () => Promise<unknown>) { return (this.#acts = this.#acts.then(work).catch(() => { /* The calendar keeps what it had. */ })); }
  #has = (stroke: string) => this.#page.doc().elements.some((e) => e.id === stroke);
  async #takeBack(stroke: string) {
    const { undo } = this.#made.get(stroke) ?? {};
    if (undo) await api("/calendar/undo", { id: undo });
    this.dates = (await api<{ dates: Dated[] }>(`/notes/pages/${this.#page.id()}/hand/date`, { stroke })).dates;
    this.peek = null;
  }
  /** Undo or Redo went from one page to another: an entry goes and comes with the line that made it. */
  turned(before: CanvasDocument, after: CanvasDocument) {
    if (!this.#made.size) return;
    const [had, has] = [before, after].map(({ elements }) => new Set(elements.map((e) => e.id)));
    for (const [stroke, { entry }] of this.#made) {
      if (had.has(stroke) && !has.has(stroke)) void this.#inTurn(() => this.#takeBack(stroke));
      else if (!had.has(stroke) && has.has(stroke)) void this.#enter(stroke, entry);
    }
  }
  /** The line under a date at this place. */
  #dateAt([x, y]: readonly number[]): Dated | null {
    if (!this.dates.length) return null;
    return this.dates.find(({ stroke }) => { const e = this.#page.doc().elements.find((one) => one.id === stroke); return e && isStroke(e) && x > e.x - 4 && x < e.x + e.w + 4 && y > e.y - 14 && y < e.y + e.h + 14; }) ?? null;
  }
  #dayOf = ({ start }: Dated, zone = deviceZone()) => (start.length === 10 ? start : wallParts(start, zone).date);
  /** A press on the line under a date opens its day in the calendar. */
  press(at: readonly number[]): boolean {
    const dated = this.#dateAt(at);
    // A page with something unsaved is not left.
    if (dated) void this.#page.save().then(() => { location.hash = `#calendar/${this.#dayOf(dated)}`; });
    return !!dated;
  }
  /** Pointed at, the line shows once more where it went. */
  async #show(dated: Dated) {
    const zone = deviceZone(), day = this.#dayOf(dated, zone), records = recordsOf(day, zone);
    await records.load();
    if (this.#pointed === dated.stroke) this.#come({ day, records, item: dated.item, zone });
  }
  #come(peek: Peek) {
    clearTimeout(this.#leaving);
    this.peek = peek;
    this.#leaving = setTimeout(() => (this.peek = null), COMES);
  }
}
const recordsOf = (day: QuickPlan["day"], zone: string) => new Records(() => ({ from: day, to: addDays(day, 1), zone, search: "" }));
