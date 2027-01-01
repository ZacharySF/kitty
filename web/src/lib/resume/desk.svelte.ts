import { ApiError, openApi } from "../api";
import { onLive } from "../live";
import { ask, pdfPath, tell } from "./api";
import { bits, inHead, isLine, spanOf, twin, type Bit } from "./bits";
import { load, Reading } from "./kit";
import { addressed, count, homeOf, sameOrder, split, titleAt, titled, UNKNOWN } from "./parts";
import { Pen } from "./pen";
import type { Fact, Known } from "./score";
import { below, copied, shifted, twins, without, type Done } from "./steps";
import type { At, Card, Doc, Entry, Finding, Idea, JobRef, Line, Opened, Page, Standing, Start, Step } from "./types";

/** What opens beside the sheet. */
export type Panel = "review" | "format" | "files" | "history" | "add";
/** One resume and its drawing, both of the same text. */
export type Sheet = { doc: Doc; page: Page };
/** The one piece that is open for writing. `caret` counts printed letters; `all` takes the whole text. */
export type Selection = {
  /** Another number for every opening. */
  n: number;
  id: string;
  caret?: number;
  all?: boolean;
  /** Its text when it was opened. */
  was: string;
  /** Where else the same words stand, in other resumes: they change with it. */
  also: At[];
  /** A new line, until the files have it, and the piece it follows. */
  made?: { bit: Bit; after: string };
};
/** One sentence about what just happened. */
export type Note = { text: string; kind: "info" | "warn"; act?: { said: string; then: () => void } };
/**
 * What a resume is held against. `counted`: what the postings of one kind of job ask for, counted by kalebtkim/internships.
 * A posting pasted here keeps what stood there before it, and the skills it was found not to ask for.
 */
export type Against =
  | { kind: "job"; job: JobRef }
  | { kind: "posting"; text: string; without?: string[]; before?: Against }
  | { kind: "track" | "role"; name: string }
  | { kind: "counted"; id: string; name: string };
const kept = <T>(name: string, start: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(`kitty.resume.${name}`) ?? "null") as T | null) ?? start;
  } catch {
    return start;
  }
};
const keep = (name: string, value: unknown): void => {
  try {
    localStorage.setItem(`kitty.resume.${name}`, JSON.stringify(value));
  } catch {
    /* It still works in this window. */
  }
};
const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The open resumes: what is on screen, what is being typed, and the way to the files. Every change is one step that can be undone. */
export class Desk {
  start = $state.raw<Start | null>(null);
  id = $state("");
  doc = $state.raw<Doc | null>(null);
  mark = $state("");
  /** Every resume with its last drawing; it stays while a newer one is on its way. */
  sheets = $state.raw<Record<string, Sheet>>({});
  /** Why there is no drawing, or no text. */
  undrawn = $state("");
  broken = $state("");
  standing = $state.raw<Record<string, Standing>>({});
  found = $state.raw<Finding[]>([]);
  sel = $state.raw<Selection | null>(null);
  /** Every resume side by side. */
  every = $state(false);
  /** What the job asks for is lit on the sheet. */
  lit = $state(false);
  /** The soft light that goes over the sheet as a recruiter's eyes do. */
  light = $state(false);
  /** The line that was just written from outside the sheet, or pulled over from another: it shows for a moment. */
  fresh = $state("");
  panel = $state<Panel | null>(null);
  note = $state.raw<Note | null>(null);
  undoable = $state(false);
  redoable = $state(false);
  against = $state.raw<Record<string, Against>>(kept("against", {}));
  /** Which parts of the review the person opened or closed. */
  folds = $state.raw<Record<string, boolean>>(kept("folds", {}));
  /** The part of the page something under the pointer is about. */
  pointed = $state<string | null>(null);

  /** The open resume as it was last drawn. */
  readonly own = $derived<Sheet | null>(this.sheets[this.id] ?? null);
  /** Every piece of the text as it is now, the open one among them while it is empty. */
  readonly pieces = $derived.by(() => {
    if (!this.doc) return [];
    const found = bits(this.doc, this.sel?.id);
    const made = this.sel?.made;
    if (made) found.splice(found.findIndex((one) => one.id === made.after) + 1, 0, made.bit);
    return found;
  });
  /** The piece that is open, and its place among them. */
  readonly openAt = $derived(this.sel ? this.pieces.findIndex((one) => (this.sel!.made ? one === this.sel!.made.bit : one.id === this.sel!.id)) : -1);
  readonly piece = $derived<Bit | null>(this.pieces[this.openAt] ?? null);
  readonly unsaved = $derived((this.start?.versions ?? []).map((one) => one.id).filter((id) => this.standing[id]?.saved === false && !this.standing[id]?.problem));

  /** This page's name, so it ignores the news of its own changes; two tabs of one window have two. */
  #me = Math.random().toString(36).slice(2);
  /** Change the resumes; every other page hears of it. */
  change = <T>(name: string, body: object): Promise<T> => tell<T>(name, { ...body, window: this.#me });

  #timers: Record<string, ReturnType<typeof setTimeout>> = {};
  /** Typing in one place in one go has one number, and is undone together. */
  #go = 1;
  #typedAt = 0;
  #opened = 0;
  /** What is typed but not written yet: dates, which are read when they are done, and a text that may not stay empty. */
  #held: { bit: Bit; text: string } | null = null;
  #opening = 0;
  #drawing = false;
  #checked = "";
  #off: (() => void)[] = [];
  /** Counts what goes into the pen and comes back, so what reads it follows. */
  #beat = $state(0);
  #pen = new Pen<Opened>((name, given) => this.#send(name, given), {
    took: (answer) => {
      this.#beat++;
      if (this.note?.kind === "warn") this.note = null;
      this.#take(answer);
    },
    failed: (error) => {
      this.#beat++;
      this.warn(error);
      if (/changed outside|no longer there/.test(error.message)) {
        this.#pen.drop();
        void this.refresh();
      }
    },
  });

  /* ---- opening ---- */

  async begin(): Promise<void> {
    let begun = false;
    let missed = false;
    this.#off = [
      onLive("resume", (message) => {
        if (message.window === this.#me) return;
        if (begun) void this.refresh();
        else missed = true;
      }),
      onLive("hello", () => {
        if (begun) void this.refresh(); // back after a break: anything may have changed
      }),
    ];
    try {
      this.#began(await ask<Start>(""));
      const last = kept("last", "");
      const ids = this.start!.versions.map((one) => one.id);
      if (ids.length && !this.id) await this.open(ids.includes(last) ? last : ids[0]);
      begun = true;
      if (missed) await this.refresh();
      else await this.#gather(ids.filter((id) => id !== this.id));
    } catch (error) {
      this.broken = said(error);
      begun = true;
    }
  }

  /** The page is closed: what was typed still goes out. */
  end(): void {
    for (const off of this.#off) off();
    for (const timer of Object.values(this.#timers)) clearTimeout(timer);
    void this.leave().then(() => this.#pen.settled());
  }

  get busy(): boolean {
    return this.#pen.busy;
  }

  #began(start: Start): void {
    this.start = start;
    for (const one of start.versions) this.#stand(one.id, { saved: one.saved, problem: one.problem });
  }

  /** Open a resume, and in it the piece at this address. What was drawn of it shows at once. */
  async open(id: string, piece?: string, caret?: number): Promise<void> {
    const turn = ++this.#opening;
    const left = this.leave();
    const ready = this.sheets[id];
    if (ready && id !== this.id) {
      this.#turn(id);
      this.doc = ready.doc;
      this.mark = ready.page.mark;
      if (piece) this.select(piece, { caret });
    }
    await left;
    await this.#pen.settled();
    try {
      const answer = await ask<Opened>("open", { id });
      if (turn !== this.#opening) return; // another one was opened meanwhile
      if (id !== this.id) this.#turn(id);
      this.broken = "";
      this.#take(answer);
      if (piece && !this.sel) this.select(piece, { caret });
    } catch (error) {
      if (turn !== this.#opening) return;
      this.id = id;
      this.doc = null;
      this.sel = null;
      this.broken = said(error);
    }
    keep("last", id);
  }
  #turn(id: string): void {
    this.id = id;
    this.sel = null;
    this.lit = this.light = false;
    this.found = [];
    this.#checked = "";
  }

  /** Take in what the server says the text is now; the drawing follows. */
  #take(answer: Opened): void {
    this.undoable = answer.undo;
    this.redoable = answer.redo;
    for (const id of answer.reached ?? []) if (id !== this.id) this.#reached(id);
    if (answer.doc.id !== this.id) return;
    const { sel, piece, openAt, pieces } = this;
    this.doc = answer.doc;
    if (sel && !sel.made) {
      // An address counts the lines before it, and there may be more or fewer now, or in another order.
      const next = bits(answer.doc, sel.id);
      const near = piece ? twin(next, pieces, openAt) : -1;
      const at = next[near]?.text === piece?.text ? near : next.findIndex((one) => one.kind === piece?.kind && one.text === piece.text);
      const found = next[at < 0 ? near : at];
      this.sel = found ? { ...sel, id: found.id } : null;
    }
    this.mark = answer.mark;
    this.#stand(this.id, { saved: answer.saved, problem: "" });
    void this.#draw();
    if (this.#checked !== answer.mark) this.#later("checks", 650, () => void this.#check());
  }

  /** Another resume prints what just changed. */
  #reached(id: string): void {
    if (!this.start?.versions.some((one) => one.id === id)) return void this.refresh(); // an undo brought it back
    this.#stand(id, { saved: false });
    this.#later(`gather ${id}`, this.every ? 120 : 600, () => void this.#gather([id]));
  }

  /** One drawing at a time, always of the newest text. */
  async #draw(): Promise<void> {
    if (this.#drawing) return;
    this.#drawing = true;
    let last = "";
    try {
      while (this.id && this.doc && this.own?.page.mark !== this.mark) {
        const { id, doc, mark } = this;
        const page = await ask<Page>("page", { id });
        if (id !== this.id) continue;
        if (page.mark === mark || page.mark === this.mark) {
          this.sheets = { ...this.sheets, [id]: { doc: page.mark === mark ? doc : this.doc!, page } };
          this.undrawn = "";
          this.#stand(id, { fits: page.fits, over: page.over, room: page.room });
        } else if (page.mark === last) break; // the files moved on; the news of it brings the new text
        last = page.mark;
      }
    } catch (error) {
      this.undrawn = said(error);
    } finally {
      this.#drawing = false;
    }
  }

  #stand(id: string, now: Standing): void {
    this.standing = { ...this.standing, [id]: { ...this.standing[id], ...now } };
  }

  /** The newest text and drawing of other resumes. */
  async #gather(ids: string[]): Promise<void> {
    for (const id of ids) {
      try {
        const [{ doc, mark, saved }, page] = await Promise.all([ask<Opened>("open", { id }), ask<Page>("page", { id })]);
        if (page.mark === mark) this.sheets = { ...this.sheets, [id]: { doc, page } };
        else this.#later(`gather ${id}`, 300, () => void this.#gather([id])); // it changed between the two answers
        this.#stand(id, { saved, problem: "", fits: page.fits, over: page.over, room: page.room });
      } catch (error) {
        this.#stand(id, { problem: said(error) });
      }
    }
  }

  async #check(): Promise<void> {
    const { id } = this;
    try {
      const answer = await ask<{ mark: string; found: Finding[] }>("checks", { id });
      if (id !== this.id || answer.mark !== this.mark) return; // changed meanwhile; the next check is on its way
      this.found = answer.found;
      this.#checked = answer.mark;
    } catch (error) {
      if (this.doc) this.warn(error); // a file that cannot be read says so in its place
    }
  }

  /** Take in what changed elsewhere. Whatever is open on screen stays open. */
  async refresh(): Promise<void> {
    await this.#pen.settled();
    try {
      this.#began(await ask<Start>(""));
    } catch (error) {
      return this.warn(error);
    }
    const ids = this.start!.versions.map((one) => one.id);
    if (!ids.length) {
      this.id = "";
      this.doc = null;
      return;
    }
    if (!ids.includes(this.id)) await this.open(ids[0]);
    else {
      const { id } = this;
      try {
        const answer = await ask<Opened>("open", { id });
        if (id === this.id) {
          this.broken = "";
          this.#take(answer);
        }
      } catch (error) {
        if (id === this.id) {
          this.doc = null;
          this.sel = null;
          this.broken = said(error);
        }
      }
    }
    await this.#gather(ids.filter((id) => id !== this.id));
  }

  /** While the server is away, typed text waits here and is sent again: setting a text twice does no harm, anything else might. */
  async #send(name: string, given: Record<string, unknown> & { step?: Step | Step[] }): Promise<Opened> {
    for (let pause = 400; ; pause = Math.min(pause * 2, 5000)) {
      try {
        return await this.change<Opened>(name, given);
      } catch (error) {
        const away = !(error instanceof ApiError) || [502, 503, 504].includes(error.status);
        if (!away || !given.step || [given.step].flat().some((one) => one.do !== "set")) throw error;
        this.warn("No answer yet. Your text is kept here until there is one.");
        await new Promise((done) => setTimeout(done, pause));
      }
    }
  }

  /* ---- changing ---- */

  write = (at: At, value: unknown, also: At[] = []): void => {
    if (Date.now() - this.#typedAt > 1200) this.#go++; // after a pause, what follows is taken back by itself
    this.#typedAt = Date.now();
    this.#pen.write(at, value, this.#go, { id: this.id }, also);
    this.#beat++;
  };
  /** What is typed into the open piece. */
  type(text: string): void {
    const { sel, piece } = this;
    if (!sel || !piece) return;
    const needed = ["name", "section", "title", "label", "skills"].includes(piece.kind) || Boolean(piece.line?.also.length);
    this.#held = (piece.kind === "dates" && !piece.entry!.dates_at) || (needed && !text.trim()) ? { bit: piece, text } : null;
    if (this.#held) return;
    const list = piece.kind === "tags" || piece.kind === "skills";
    this.write(piece.kind === "dates" ? piece.entry!.dates_at! : piece.at, list ? split(text) : text, sel.also);
  }
  /** Text typed here is still on its way to the server. */
  waiting = (at: At): boolean => (void this.#beat, this.#pen.waiting(at));
  /** A text as the person last typed it, also before the server has it. */
  newest = (at: At, text: string): string => (void this.#beat, (this.#pen.typed(at) as string | undefined) ?? text);
  /** One change, or several that are undone together. */
  step = (step: Step | Step[]): Promise<Opened | null> => this.#pen.tell("do", { id: this.id, step });

  #later(name: string, delay: number, then: () => void): void {
    clearTimeout(this.#timers[name]);
    this.#timers[name] = setTimeout(then, delay);
  }

  undo = (): Promise<void> => this.#back("undo", () => this.undoable);
  redo = (): Promise<void> => this.#back("redo", () => this.redoable);
  async #back(way: "undo" | "redo", can: () => boolean): Promise<void> {
    await this.#pen.settled();
    const before = JSON.stringify(this.doc);
    const answer = can() ? await this.#pen.tell(way, { id: this.id }) : null;
    const elsewhere = answer && JSON.stringify(answer.doc) === before ? answer.reached?.[0] : undefined;
    if (elsewhere && !this.every) this.say(`${way === "undo" ? "Undone" : "Done again"} in ${titled(elsewhere)}`);
  }

  async restore(moment: string): Promise<void> {
    if (await this.#pen.tell("restore", { id: this.id, moment })) this.say("Restored", { said: "Undo", then: () => void this.undo() });
  }
  answer = (idea: Idea, yes: boolean): Promise<Opened | null> => this.#pen.tell("answer", { id: this.id, idea: idea.id, yes });
  async confirm(line: Line, role: string): Promise<void> {
    await this.#pen.settled();
    if (!(await this.#pen.tell("confirm", { id: this.id, key: line.key, role }))) return;
    this.say("Added to your facts");
    await this.#check();
  }

  /** Carry out what a key or a pull means. */
  async #do({ steps, open, made, said }: Done, after = ""): Promise<void> {
    const n = made || !this.sel ? ++this.#opened : this.sel.n;
    if (made) this.sel = { n, id: made.id, was: "", also: [], made: { bit: made, after } };
    const step = steps.length === 1 ? steps[0] : steps;
    const answer = await this.#pen.tell("do", { id: this.id, step }, () => {
      if (this.sel?.n !== n && (this.sel || !open)) return; // another piece was opened meanwhile
      if (made) this.sel = { ...this.sel!, made: undefined };
      else if (open) this.#show(open, { all: !this.sel });
    });
    if (!answer && made && this.sel?.n === n) this.sel = null;
    if (answer && said) this.say(said, { said: "Undo", then: () => void this.undo() });
  }
  /** Enter: a new line after the open one. False where there can be none. */
  below(): boolean {
    const { doc, piece, pieces, openAt } = this;
    const done = doc && piece && below(doc, piece);
    if (!done) return false;
    const of = piece.line ? openAt : pieces.findLastIndex((one) => one.entry === piece.entry && one.group === piece.group && one.kind === piece.kind || (one.entry !== undefined && one.entry === piece.entry && !one.line));
    void this.leave();
    void this.#do(done, pieces[Math.max(openAt, of)].id);
    return true;
  }
  /** Take the open piece off this resume and go to the one before it. */
  drop(empty = false): void {
    const { doc, piece, pieces, openAt } = this;
    if (!doc || !piece || this.sel!.made) return;
    const done = without(doc, piece, empty);
    if (typeof done === "string") return this.warn(done);
    this.#held = null;
    this.sel = null;
    if (!done.said) this.#show(pieces[Math.max(0, openAt - 1)].id);
    void this.#do(done);
  }
  /** Move the open line one place; with its heading a whole project, job or section. */
  shift(by: -1 | 1): void {
    const { doc, piece } = this;
    const step = doc && piece && shifted(doc, piece, by);
    if (step?.do === "move" && piece?.kind === "section") void this.moveSection(step.from, step.to);
    else if (step) void this.step(step);
  }
  /** One more part from the list of what could be on the page. */
  put(step: Step | Step[], open?: string): void {
    void this.leave();
    void this.#do({ steps: [step].flat(), open });
  }
  /** Print a piece of one resume on another too. */
  async copyTo(from: string, bit: Bit, to: string): Promise<boolean> {
    const steps = copied(this.sheets[from].doc, bit, this.sheets[to].doc);
    if (typeof steps === "string") {
      this.warn(steps);
      return false;
    }
    if (!(await this.#pen.tell("do", { id: to, step: steps.length === 1 ? steps[0] : steps }))) return false;
    await this.#gather([to]);
    this.flash(bit.id);
    return true;
  }

  flash(id: string): void {
    this.fresh = id;
    this.#later("fresh", 2800, () => (this.fresh = ""));
  }

  /** Leave whatever is open. It closes at once, also when its text is still on its way; a line left empty goes away. */
  async leave(): Promise<void> {
    const { sel, piece } = this;
    const held = this.#held;
    this.#held = null;
    this.sel = null;
    if (!sel || !piece) return;
    if (held?.bit.kind === "dates") return this.date(held.bit.entry!, held.text);
    const text = this.newest(piece.at, piece.text);
    if (held && !piece.line) {
      if (text !== sel.was) this.write(piece.at, piece.kind === "skills" ? split(sel.was) : sel.was, sel.also); // it may not be empty: what stood there comes back
      return;
    }
    if (!(isLine(piece) || piece.kind === "contact") || (!held && text.trim())) return;
    if (held && text !== sel.was) this.write(piece.at, sel.was, sel.also); // the other resumes that print it keep their words
    await this.#pen.settled();
    const now = this.doc && bits(this.doc, sel.id).find((one) => one.id === sel.id);
    if (!now || (!held && now.text.trim()) || (this.sel as Selection | null)?.id === sel.id) return;
    const done = without(this.doc!, now, true);
    if (typeof done !== "string") await this.#do(done);
  }
  /** The dates of a project, a job or a school, as somebody writes them. */
  async date(entry: Entry, text: string): Promise<void> {
    if (text.trim() === entry.dates) return;
    const home = entry.fields.start.slice(0, -1);
    const { start, end, expected } = spanOf(text);
    const was = /expected/i.test(entry.dates);
    await this.step([...(["start", "end"] as const).map((key): Step => ({ do: "set", at: entry.fields[key], value: { start, end }[key] })), ...(was !== expected ? [{ do: "set", at: [...home, "expected"], value: expected } as Step] : [])]);
  }

  /** Move a section of this resume; the others keep their order unless told to follow. */
  async moveSection(from: number, to: number): Promise<void> {
    if (!this.doc || !(await this.step({ do: "move", at: [this.id, "sections"], from, to }))) return;
    const others = this.start!.versions.length - 1;
    if (others) this.say("Section moved", { said: `Same in the other ${others}`, then: () => void this.#orderAll() });
  }
  async #orderAll(): Promise<void> {
    this.note = null;
    try {
      const docs = await Promise.all(this.start!.versions.filter((one) => one.id !== this.id && !this.standing[one.id]?.problem).map(async (one) => (await ask<Opened>("open", { id: one.id })).doc));
      const steps = docs.flatMap((doc) => sameOrder(this.doc!, doc));
      if (steps.length) await this.step(steps);
      this.say(steps.length ? "Every resume has this order now" : "The others have this order already");
    } catch (error) {
      this.warn(error);
    }
  }

  /* ---- whole resumes ---- */

  async save(): Promise<void> {
    await this.#pen.settled();
    const ids = this.unsaved.length ? this.unsaved : [this.id];
    try {
      const { saved } = await this.change<{ saved: { id: string; fits: boolean }[] }>("save", { ids });
      for (const one of saved) this.#stand(one.id, { saved: true });
      const over = saved.filter((one) => !one.fits).map((one) => titled(one.id));
      this.say(`${count(saved.length, "PDF")} exported${over.length ? `; ${over.join(", ")} runs over` : ""}`, { said: "Open", then: () => void openApi(pdfPath(this.id)) });
      this.#began(await ask<Start>(""));
    } catch (error) {
      this.warn(error);
    }
  }

  async copy(title: string): Promise<boolean> {
    return (await this.#made(() => this.change<{ id: string }>("copy", { id: this.id, title }))) !== null;
  }
  /** Open the resume to use for a job: its own copy, else the one that fits it best. */
  async tailor(job: JobRef, from?: string): Promise<void> {
    const made = await this.#made(() => this.change<{ id: string }>("tailor", from ? { job: job.id, id: from } : { job: job.id }));
    if (!made) return;
    this.holdAgainst({ kind: "job", job });
    this.lit = true;
  }
  async #made(make: () => Promise<{ id: string }>): Promise<string | null> {
    await this.#pen.settled();
    try {
      const { id } = await make();
      if (!this.start?.versions.some((one) => one.id === id)) this.#began(await ask<Start>(""));
      await this.open(id);
      return id;
    } catch (error) {
      this.warn(error);
      return null;
    }
  }

  async remove(): Promise<void> {
    await this.#pen.settled();
    const { id, start } = this;
    const at = start!.versions.findIndex((one) => one.id === id);
    try {
      const { versions } = await this.change<{ versions: Card[] }>("remove", { id });
      this.#began({ ...start!, versions });
      await this.open(versions[Math.min(at, versions.length - 1)].id);
      this.say(`${titled(id)} is deleted`, { said: "Undo", then: () => void this.undo().then(() => this.open(id)) });
    } catch (error) {
      this.warn(error);
    }
  }

  holdAgainst(one: Against | null): void {
    const { [this.id]: _, ...rest } = this.against;
    this.against = one ? { ...rest, [this.id]: one } : rest;
    keep("against", this.against);
  }
  fold(name: string, open: boolean): void {
    this.folds = { ...this.folds, [name]: open };
    keep("folds", this.folds);
  }

  /* ---- the drawing as a reader sees it ---- */

  #read: { page: Page; reading: Reading } | null = null;
  /** The drawing on screen, read for the score. */
  async reading(): Promise<Reading> {
    const kit = await load();
    const { page } = this.own!;
    if (this.#read?.page !== page) this.#read = { page, reading: new Reading(kit, page) };
    return this.#read.reading;
  }
  /** The facts, and which part of the page each is about. */
  async known(): Promise<Known> {
    const { facts } = await ask<{ facts: Fact[] }>("facts", { id: this.id });
    const { doc } = this.own!;
    return { facts, home: (fact) => homeOf(doc, fact), title: (key) => titleAt(doc, key) };
  }

  /* ---- small answers for the parts ---- */

  /** What the checks say about one part of the page. */
  about = (part: string): Finding[] => this.found.filter((one) => one.key === part);
  /** Whether the person can settle one of these by saying that the line is true. */
  unknown = (found: Finding[]): boolean => found.some((one) => one.level !== "info" && UNKNOWN.has(one.rule));

  /** Open a piece for writing, or none. */
  select(id: string | null, how: Pick<Selection, "caret" | "all"> = {}): void {
    void this.leave();
    if (id) this.#show(id, how);
  }
  #show(id: string, how: Pick<Selection, "caret" | "all"> = {}): void {
    const bit = this.doc && bits(this.doc, id).find((one) => one.id === id);
    if (!bit) return;
    this.#go++;
    const others = Object.values(this.sheets).filter((one) => one.doc.id !== this.id).map((one) => one.doc);
    this.sel = { n: ++this.#opened, id, was: bit.text, also: twins(bit, others), ...how };
  }
  /** Open the part of the resume a finding is about. */
  selectKey(key: string): void {
    this.pointed = null;
    const part = this.pieces.find((one) => one.part === key && !inHead(one)) ?? this.pieces.find((one) => one.part === key);
    if (part) this.select(part.id);
  }

  say(text: string, act?: Note["act"]): void {
    this.note = { text, kind: "info", act };
    this.#later("note", 7000, () => (this.note = null));
  }
  warn(error: unknown): void {
    clearTimeout(this.#timers.note);
    this.note = { text: said(error), kind: "warn" };
  }
}
