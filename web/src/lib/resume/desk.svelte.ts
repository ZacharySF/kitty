import { ApiError, openApi } from "../api";
import { onLive } from "../live";
import { ask, pdfPath, tell } from "./api";
import * as eyes from "./eyes";
import { load, Reading } from "./kit";
import { addressed, allLines, count, flipped, freshName, homeOf, layBoard, printed, sameOrder, titleAt, titled, UNKNOWN, type Block, type Board } from "./parts";
import { Pen } from "./pen";
import type { Fact, Known } from "./score";
import type { At, Card, Doc, Entry, Finding, Idea, JobRef, Line, Opened, Page, Place, Section, Standing, Start, Step } from "./types";

export type Tab = "lines" | "review" | "board" | "files" | "history";
/** The one part that is open for writing. */
export type Selection = { kind: "head" | "line" | "group" | "top" | "about"; id: string; place?: "list" | "page"; caret?: number };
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
export type Look = { seconds: number; seen?: eyes.Look; eye?: eyes.Eye | null; picture?: eyes.Picture; stop?: () => void };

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
  /** The last drawing with the text it was made from; both stay while a newer one is on its way. */
  drawn = $state.raw<{ doc: Doc; page: Page } | null>(null);
  /** Why there is no drawing, or no text. */
  undrawn = $state("");
  broken = $state("");
  standing = $state.raw<Record<string, Standing>>({});
  found = $state.raw<Finding[]>([]);
  sel = $state.raw<Selection | null>(null);
  tab = $state<Tab>("lines");
  board = $state.raw<Board | null>(null);
  note = $state.raw<Note | null>(null);
  look = $state.raw<Look | null>(null);
  undoable = $state(false);
  redoable = $state(false);
  against = $state.raw<Record<string, Against>>(kept("against", {}));
  /** Which parts of the review the person opened or closed. */
  folds = $state.raw<Record<string, boolean>>(kept("folds", {}));
  /** The part of the page something under the pointer is about. */
  pointed = $state<string | null>(null);

  /** The drawing of the open resume; null while the one from before still stands there. */
  readonly own = $derived(this.drawn?.doc.id === this.id ? this.drawn : null);
  /** Where each part of the text stands on the drawing, by its address. */
  readonly places = $derived.by(() => {
    const places = new Map<string, Place>();
    if (this.own) for (const part of printed(this.own.doc)) places.set(part.id, this.own.page.places[part.key]);
    return places;
  });
  /** What the checks say about each part, by its address. */
  readonly flags = $derived.by(() => {
    const flags = new Map<string, Finding[]>();
    if (!this.doc) return flags;
    const parts = new Map(printed(this.doc).map((part) => [part.key, part.id]));
    for (const one of this.found) {
      const id = one.key && parts.get(one.key);
      if (id) flags.set(id, [...(flags.get(id) ?? []), one]);
    }
    return flags;
  });
  /** How many simulated recruiters read each part, by its address. */
  readonly seen = $derived.by(() => {
    const seen = new Map<string, number>();
    if (this.look?.seen && this.drawn) for (const part of printed(this.drawn.doc)) seen.set(part.id, this.look.seen.lines[part.key] ?? 0);
    return seen;
  });
  readonly unsaved = $derived((this.start?.versions ?? []).map((one) => one.id).filter((id) => this.standing[id]?.saved === false && !this.standing[id]?.problem));

  /** This page's name, so it ignores the news of its own changes; two tabs of one window have two. */
  #me = Math.random().toString(36).slice(2);
  /** Change the resumes; every other page hears of it. */
  change = <T>(name: string, body: object): Promise<T> => tell<T>(name, { ...body, window: this.#me });

  #timers: Record<string, ReturnType<typeof setTimeout>> = {};
  /** Typing in one place in one go has one number, and is undone together. */
  #go = 1;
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
      else await this.#stands(ids);
    } catch (error) {
      this.broken = said(error);
      begun = true;
    }
  }

  /** The page is closed: what was typed still goes out. */
  end(): void {
    for (const off of this.#off) off();
    for (const timer of Object.values(this.#timers)) clearTimeout(timer);
    this.look?.stop?.();
    void this.#pen.settled();
  }

  get busy(): boolean {
    return this.#pen.busy;
  }

  #began(start: Start): void {
    this.start = start;
    for (const one of start.versions) this.#stand(one.id, { saved: one.saved, problem: one.problem });
  }

  async open(id: string, sel: Selection | null = null): Promise<void> {
    const turn = ++this.#opening;
    await this.leave();
    await this.#pen.settled();
    try {
      const answer = await ask<Opened>("open", { id });
      if (turn !== this.#opening) return; // another one was opened meanwhile
      if (id !== this.id) {
        this.id = id;
        this.found = [];
        this.#checked = "";
      }
      this.broken = "";
      this.sel = sel;
      this.#take(answer);
    } catch (error) {
      if (turn !== this.#opening) return;
      this.id = id;
      this.doc = null;
      this.sel = null;
      this.broken = said(error);
    }
    keep("last", id);
  }

  /** Take in what the server says the text is now; the drawing follows. */
  #take(answer: Opened): void {
    this.undoable = answer.undo;
    this.redoable = answer.redo;
    if (answer.doc.id !== this.id) return;
    this.doc = answer.doc;
    this.mark = answer.mark;
    this.#stand(this.id, { saved: answer.saved, problem: "" });
    for (const id of answer.reached ?? []) this.#reached(id);
    void this.#draw();
    if (this.#checked !== answer.mark) this.#later("checks", 650, () => void this.#check());
  }

  /** Another resume prints what just changed. */
  #reached(id: string): void {
    if (!this.start?.versions.some((one) => one.id === id)) return void this.refresh(); // an undo brought it back
    this.#stand(id, { saved: false });
    this.#later(`stand ${id}`, 900, () => void this.#stands([id]));
  }

  /** One drawing at a time, always of the newest text. */
  async #draw(): Promise<void> {
    if (this.#drawing) return;
    this.#drawing = true;
    let last = "";
    try {
      while (this.id && this.doc && (this.drawn?.page.mark !== this.mark || this.drawn.doc.id !== this.id)) {
        const { id, doc, mark } = this;
        const page = await ask<Page>("page", { id });
        if (id !== this.id) continue;
        if (page.mark === mark || page.mark === this.mark) {
          this.drawn = { doc: page.mark === mark ? doc : this.doc!, page };
          this.undrawn = "";
          this.#stand(id, { fits: page.fits, over: page.over, room: page.room });
          if (this.look?.seen) this.#later("look", 250, () => void this.lookFor(this.look?.seconds ?? 7));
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

  async #stands(ids: string[]): Promise<void> {
    for (const id of ids) {
      try {
        this.#stand(id, { ...(await ask<Standing>("status", { id })), problem: "" });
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
    if (this.board) await this.layBoard();
    await this.#stands(ids.filter((id) => id !== this.id));
  }

  /** While the server is away, typed text waits here and is sent again: setting a text twice does no harm, anything else might. */
  async #send(name: string, given: Record<string, unknown> & { step?: Step | Step[] }): Promise<Opened> {
    for (let pause = 400; ; pause = Math.min(pause * 2, 5000)) {
      try {
        return await this.change<Opened>(name, given);
      } catch (error) {
        const away = !(error instanceof ApiError) || [502, 503, 504].includes(error.status);
        if (!away || !given.step || Array.isArray(given.step) || given.step.do !== "set") throw error;
        this.warn("No answer yet. Your text is kept here until there is one.");
        await new Promise((done) => setTimeout(done, pause));
      }
    }
  }

  /* ---- changing ---- */

  write = (at: At, value: unknown): void => {
    this.#pen.write(at, value, this.#go, { id: this.id });
    this.#beat++;
  };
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
    const { mark } = this;
    const answer = can() ? await this.#pen.tell(way, { id: this.id }) : null;
    const elsewhere = answer?.mark === mark ? answer.reached?.[0] : undefined;
    if (elsewhere && !this.board) this.say(`${way === "undo" ? "Undone" : "Done again"} in ${titled(elsewhere)}`);
    if (this.board) await this.layBoard();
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

  /** Put a line on the page or take it off; false when that could not be saved. */
  async toggle(entry: Entry, line: Line): Promise<boolean> {
    const on = entry.lines.filter((one) => one.on).map((one) => one.name);
    const next = line.on ? on.filter((name) => name !== line.name) : [...on, line.name];
    if (next.length) return (await this.step({ do: "set", at: entry.chosen, value: next })) !== null;
    this.say(`${entry.title} is off this resume`, { said: "Undo", then: () => void this.undo() });
    return (await this.step({ do: "remove", at: entry.at })) !== null;
  }

  dropEntry(section: Section, entry: Entry): void {
    this.sel = null;
    if (section.entries.length === 1) return this.warn("A section needs at least one.");
    void this.step({ do: "remove", at: entry.at });
  }

  async addLine(entry: Entry, text: string, from: string[]): Promise<void> {
    const value = { text, from };
    if (!entry.block) {
      await this.step({ do: "insert", at: entry.bullets, index: entry.lines.length, value });
      return this.select({ kind: "line", id: addressed([...entry.bullets, entry.lines.length, "text"]), place: "list" });
    }
    const name = freshName(entry.lines);
    const lines = entry.lines[0].whole.slice(0, -1);
    await this.step([{ do: "insert", at: lines, index: name, value }, { do: "set", at: entry.chosen, value: [...entry.lines.filter((line) => line.on).map((line) => line.name), name] }]);
    this.select({ kind: "line", id: addressed([...lines, name, "text"]), place: "list" });
  }

  deleteLine(entry: Entry | null, line: Line): void {
    if (this.is("line", line.at)) this.sel = null;
    if (!entry || !line.name) return void this.step({ do: "remove", at: line.whole });
    const left = entry.lines.filter((one) => one.on && one !== line).map((one) => one.name);
    if (!left.length) return this.warn("A project needs at least one line.");
    void this.step([{ do: "set", at: entry.chosen, value: left }, { do: "remove", at: line.whole }]);
  }

  /** Leave whatever is open. It closes at once, also when its text is still on its way; a line left empty goes away. */
  async leave(): Promise<void> {
    const { sel } = this;
    this.sel = null;
    if (sel?.kind !== "line" || !this.doc) return;
    await this.#pen.settled();
    const left = this.doc && allLines(this.doc).find(({ line }) => addressed(line.at) === sel.id);
    if (left?.entry && !left.line.text.trim() && !this.is("line", left.line.at)) this.deleteLine(left.entry, left.line);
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
      const docs = await Promise.all(this.#sound().filter((one) => one.id !== this.id).map(async (one) => (await ask<Opened>("open", { id: one.id })).doc));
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
    this.tab = "review";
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

  /* ---- every line against every resume ---- */

  #sound = (): Card[] => this.start!.versions.filter((one) => !this.standing[one.id]?.problem);

  async layBoard(): Promise<void> {
    try {
      this.board = layBoard(await Promise.all(this.#sound().map(async (one) => (await ask<Opened>("open", { id: one.id })).doc)));
    } catch (error) {
      this.warn(error);
    }
  }

  async flip(id: string, block: Block, line: Line, on: boolean): Promise<void> {
    const step = flipped(this.board!, id, block.name, line.name, on);
    if (typeof step === "string") return this.warn(step);
    await this.#pen.settled();
    try {
      const answer = await this.change<Opened>("do", { id, step });
      this.#take(answer);
      if (id !== this.id) for (const other of [id, ...(answer.reached ?? [])]) if (other !== this.id) this.#reached(other);
      if (answer.reached?.includes(this.id)) this.#take(await ask<Opened>("open", { id: this.id }));
      await this.layBoard();
    } catch (error) {
      this.warn(error);
    }
  }

  openLine(block: Block, line: Line): void {
    const docs = Object.values(this.board!.docs);
    const home = docs.find((one) => one.entries[block.name]?.names.includes(line.name)) ?? docs.find((one) => one.entries[block.name]);
    if (!home) return;
    this.tab = "lines";
    void this.open(home.doc.id, { kind: "line", id: addressed(line.at), place: "list" });
  }

  /* ---- the drawing as a reader sees it ---- */

  #read: { page: Page; reading: Reading } | null = null;
  /** The drawing on screen, read for the score. */
  async reading(): Promise<Reading> {
    const kit = await load();
    const { page } = this.drawn!;
    if (this.#read?.page !== page) this.#read = { page, reading: new Reading(kit, page) };
    return this.#read.reading;
  }
  /** The facts, and which part of the page each is about. */
  async known(): Promise<Known> {
    const { facts } = await ask<{ facts: Fact[] }>("facts", { id: this.id });
    const { doc } = this.drawn!;
    return { facts, home: (fact) => homeOf(doc, fact), title: (key) => titleAt(doc, key) };
  }

  async toggleLook(): Promise<void> {
    if (this.look) {
      this.look.stop?.();
      this.look = null;
      return;
    }
    this.sel = null;
    this.look = { seconds: 7 };
    await this.lookFor(7);
  }
  async lookFor(seconds: number): Promise<void> {
    if (!this.look || !this.drawn) return;
    try {
      const reading = await this.reading();
      if (!this.look) return; // closed meanwhile
      this.look.stop?.();
      this.look = { seconds, seen: eyes.simulate(reading, seconds) };
    } catch (error) {
      this.look = null;
      this.warn(error);
    }
  }
  async watch(): Promise<void> {
    const reading = await this.reading();
    if (!this.look?.seen) return;
    this.look.stop?.();
    const { seconds, seen } = this.look;
    const stop = eyes.play(reading, seen, seconds, (eye, picture) => {
      this.look = { seconds, seen, stop, eye, picture };
    }, () => {
      this.look = { seconds, seen };
    });
    this.look = { seconds, seen, stop, eye: null };
  }

  /* ---- small answers for the parts ---- */

  is = (kind: Selection["kind"], at: At): boolean => this.sel?.kind === kind && this.sel.id === addressed(at);
  place = (at: At): Place | undefined => this.places.get(addressed(at));
  about = (at: At): Finding[] => this.flags.get(addressed(at)) ?? [];
  /** Whether the person can settle one of these by saying that the line is true. */
  unknown = (found: Finding[]): boolean => found.some((one) => one.level !== "info" && UNKNOWN.has(one.rule));

  select(sel: Selection | null): void {
    void this.leave();
    this.sel = sel;
    this.#go++;
    if (sel) this.tab = "lines";
  }
  /** Open the part of the resume a finding is about. */
  selectKey(key: string): void {
    this.pointed = null;
    const part = this.doc && printed(this.doc).find((one) => one.key === key);
    if (part) this.select({ kind: part.kind, id: part.id, place: "list" });
    else this.tab = "lines";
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
