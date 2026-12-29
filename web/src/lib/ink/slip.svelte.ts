/**
 * The sheet from the corner of the window as a page of Notes: made with the first stroke, named after where he was and when,
 * with a picture of what was open under it. For ten minutes it is the same sheet again, then the next one. An empty one was
 * never there.
 */
import { api, ApiError } from "../api";
import { createNotePage } from "../noteClasses";
import { awaitImport } from "../notes/importFile";
import { emptyDocument, uid, type CanvasDocument, type CanvasElement } from "../notesCanvas";

export const WIDE = 420, HIGH = 300;
/** So long it is the same sheet, in ms. */
const SAME = 10 * 60_000;
const RESTS = 650, AGAIN = 5000;
const KEY = "kitty.corner";
/** Where the picture stands under the ink, and where the page shows both when Notes opens it. */
const PICTURE = { y: HIGH + 24, w: 800 }, VIEW = { x: 48, y: 58, zoom: 1 };
type Page = { id: number; revision: number; title: string; document: CanvasDocument };
type Picture = { data: string; w: number; h: number };

/** `mine` with what happened to the page elsewhere since it was `known`. */
function rebased(mine: CanvasDocument, known: CanvasDocument, theirs: CanvasDocument): CanvasDocument {
  const had = new Map(known.elements.map((e) => [e.id, e])), has = new Map(mine.elements.map((e) => [e.id, e]));
  const stay = theirs.elements.filter((e) => !had.has(e.id) || has.has(e.id)).map((e) => { const own = has.get(e.id); return own && own !== had.get(e.id) ? own : e; }), there = new Set(stay.map((e) => e.id));
  return { ...theirs, elements: [...stay, ...mine.elements.filter((e) => !there.has(e.id) && !had.has(e.id))] };
}

class Slip {
  /** The ink on it. */
  doc = $state.raw<CanvasDocument>(emptyDocument());
  /** What else is on its page: the picture under the ink. */
  #under: CanvasElement[] = [];
  #page: Page | null = null;
  /** When he last had it. */
  #at = 0;
  #title = "";
  #dirty = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #acts: Promise<unknown> = Promise.resolve();
  #picture: Picture | null = null;

  get #whole(): CanvasDocument { return { ...this.doc, elements: [...this.#under, ...this.doc.elements] }; }
  #take(page: Page, whole: CanvasDocument) {
    this.#page = page;
    this.#under = whole.elements.filter((e) => e.kind === "image");
    this.doc = { ...whole, elements: whole.elements.filter((e) => e.kind !== "image") };
  }
  #clear() { this.#page = null; this.#under = []; this.doc = emptyDocument(); }
  /** Whether what is pulled up now is the sheet of before. */
  get #same() { return Date.now() - this.#at < SAME; }
  /** He pulls it up, where `place` is open. */
  open(place: string) {
    if (!this.#at) { try { const { page, at } = JSON.parse(localStorage.getItem(KEY)!); this.#at = at; if (this.#same) this.#fetch(page); } catch { /* There was none. */ } }
    if (this.#same) this.#fetch(this.#page?.id); else this.#clear();
    this.#title = `${place}, ${new Date().toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
    this.#at = Date.now();
  }
  /** As it is now: he may have written on it in Notes, or thrown it away. */
  #fetch(id: number | undefined) {
    if (!id) return;
    this.#inTurn(async () => {
      try {
        const page = await api<Page>(`/notes/pages/${id}`);
        this.#take(page, rebased(this.#whole, this.#page?.document ?? emptyDocument(), page.document));
      } catch (cause) {
        if (!(cause instanceof ApiError) || cause.status !== 404) return;
        const known = new Set(this.#page?.document.elements.map((e) => e.id));
        const own = this.doc.elements.filter((e) => !known.has(e.id));
        this.#clear();
        this.doc = { ...this.doc, elements: own };
      }
    });
  }
  #inTurn(work: () => Promise<void>) { return (this.#acts = this.#acts.then(work).catch(() => { /* What is not stored yet is tried again. */ })); }

  /** What is open is seen before the sheet lies over it. Resolves once it was, or after a moment. */
  look(): Promise<void> {
    // Only the desktop app can make a picture of its window.
    if (document.documentElement.dataset.window !== "transparent" || (this.#same && this.#page)) return Promise.resolve();
    this.#picture = null;
    return new Promise((done) => {
      const seen = (event: Event) => {
        window.removeEventListener("kitty:sight", seen);
        const { data } = (event as CustomEvent<{ data: string }>).detail;
        this.#picture = { data, w: innerWidth, h: innerHeight };
        done();
      };
      window.addEventListener("kitty:sight", seen);
      setTimeout(done, 90);
      api("/desktop/command", { command: "sight" }).catch(() => window.removeEventListener("kitty:sight", seen));
    });
  }
  changed() {
    this.#at = Date.now();
    this.#dirty = true;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#save(), RESTS);
  }
  /** It is put away: what is on it is stored now, and a page with nothing on it goes. */
  shut() {
    this.#at = Date.now();
    clearTimeout(this.#timer);
    this.#save();
    this.#inTurn(async () => {
      if (!this.#page) return;
      if (this.doc.elements.length) { localStorage.setItem(KEY, JSON.stringify({ page: this.#page.id, at: this.#at })); return; }
      await api(`/notes/pages/${this.#page.id}/delete`, { revision: this.#page.revision, confirm: true });
      this.#clear();
      localStorage.removeItem(KEY);
    });
  }
  #save() {
    this.#inTurn(async () => {
      while (this.#dirty) {
        this.#dirty = false;
        try { await this.#store(); }
        catch (cause) {
          this.#dirty = true;
          const status = cause instanceof ApiError ? cause.status : 0;
          if (status === 409 && this.#page) {
            const page = await api<Page>(`/notes/pages/${this.#page.id}`);
            this.#take(page, rebased(this.#whole, this.#page.document, page.document));
          } else if (status === 404) this.#page = null;
          else { this.#timer = setTimeout(() => this.#save(), AGAIN); return; }
        }
      }
    });
  }
  async #store() {
    if (!this.#page) {
      if (!this.doc.elements.length) return;
      const id = await createNotePage();
      this.#page = { ...(await api<Page>(`/notes/pages/${id}`)), title: this.#title };
      void api(`/notes/pages/${id}/viewport`, { revision: 1, viewport: VIEW }).catch(() => {});
    }
    const document = this.#whole, { id, title, revision } = this.#page, saved = await api<Page>(`/notes/pages/${id}`, { revision, title, document });
    this.#page = { id, title, revision: saved.revision, document };
    if (this.#picture && !this.#under.length && this.doc.elements.length) await this.#lay(this.#picture);
  }
  /** Puts the picture of what was open under the ink. */
  async #lay({ data, w, h }: Picture) {
    this.#picture = null;
    const { attachments: [kept] } = await awaitImport<{ attachments: { id: string }[] }>(await api("/notes/attachments", { data, name: "What was open" }));
    const e: CanvasElement = { id: uid(), kind: "image", layer: this.doc.layers[0].id, x: 0, y: PICTURE.y, w: PICTURE.w, h: Math.round((PICTURE.w * h) / w), color: "#86868b", fill: "none", width: 1, attachment: kept.id };
    this.#under = [e];
    this.#dirty = true;
  }
}
export const slip = new Slip();
