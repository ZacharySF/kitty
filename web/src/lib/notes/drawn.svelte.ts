/**
 * The drawn pages and a small picture of each, kept on this computer (server/src/notes/drawn.rs). A page's picture is made
 * when it is left, and those that are missing while nothing else goes on, so that they are there when he looks for one.
 */
import { api, apiFetch } from "../api";
import { isClass, type Data } from "../classes/meeting";
import { loadClasses, type NoteClass } from "../noteClasses";
import { sixDigits, type CanvasDocument } from "../notesCanvas";
import { base64 } from "./importFile";
import { coloursNow, paintPage } from "./picture";
import { inSemester, semesterFrom, type DrawnPage } from "./semester";

type Known = { document: CanvasDocument; revision: number };
/** Nothing was pressed or moved for this long, and how often it is looked, in ms. */
const IDLE = 5000, LOOKS = 3000, RESTS = 60_000;
/** The classes are asked for again after so long. */
const FRESH = 10 * 60_000, YEAR = 366 * 86_400_000;

class Drawn {
  pages = $state.raw<DrawnPage[]>([]);
  classes = $state.raw<NoteClass[]>([]);
  #from = $state(0);
  /** The pages of the running semester, the oldest first. */
  here = $derived(inSemester(this.pages, this.#from));
  #asked = 0;
  #loading: Promise<DrawnPage[]> | null = null;
  #blobs = new Map<number, { is: string; blob: Promise<Blob | null> }>();
  #working: Promise<unknown> = Promise.resolve();

  /** All drawn pages as they are now. */
  load(): Promise<DrawnPage[]> {
    return (this.#loading ??= this.#load().finally(() => (this.#loading = null)));
  }
  async #load() {
    const [{ pages }, classes] = await Promise.all([api<{ pages: DrawnPage[] }>("/notes/drawn"), loadClasses(true), this.#semester()]);
    this.classes = classes;
    this.pages = pages;
    const there = new Set(pages.map((page) => page.id));
    for (const id of this.#blobs.keys()) if (!there.has(id)) this.#blobs.delete(id);
    return pages;
  }
  async #semester() {
    if (Date.now() - this.#asked < FRESH) return;
    this.#asked = Date.now();
    const now = Date.now(), range = new URLSearchParams({ start: new Date(now - YEAR).toISOString(), end: new Date(now + 60_000).toISOString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" });
    // Without a calendar there are no classes to go by.
    const data = await api<Data>(`/calendar?${range}`).catch((): Data => ({ events: [], calendars: [], subjects: [] }));
    this.#from = semesterFrom(data.events.filter((event) => isClass(event, data)).map((event) => Date.parse(event.start)), now);
  }

  #look = () => sixDigits(coloursNow().paper).slice(1);
  #isFresh(page: DrawnPage) { return page.picture?.revision === page.revision && page.picture.look === this.#look(); }
  /** The page's picture. One of an older page is better than none; without any it is made now. */
  picture(page: DrawnPage): Promise<Blob | null> {
    const is = page.picture ? `${page.picture.revision} ${page.picture.look}` : "", known = this.#blobs.get(page.id);
    if (known && (known.is === is || !is)) return known.blob;
    const blob = page.picture ? apiFetch(`/notes/pages/${page.id}/picture`).then((answer) => (answer.ok ? answer.blob() : null), () => null) : this.make(page.id);
    this.#blobs.set(page.id, { is, blob });
    return blob;
  }
  /** Makes the picture of a page as it is saved, one after the other, and keeps it. */
  make(id: number, known?: Known): Promise<Blob | null> {
    const made = this.#working.then(async () => {
      const { document: doc, revision } = known ?? (await api<Known>(`/notes/pages/${id}`)), look = this.#look();
      const canvas = await paintPage(doc, coloursNow()), blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
      if (!blob) return null;
      await api(`/notes/pages/${id}/picture`, { revision, look, data: await base64(blob) });
      this.#blobs.set(id, { is: `${revision} ${look}`, blob: Promise.resolve(blob) });
      this.pages = this.pages.map((page) => (page.id === id ? { ...page, revision: Math.max(page.revision, revision), picture: { revision, look } } : page));
      return blob;
    }).catch(() => null);
    this.#working = made;
    return made;
  }
  /** Makes what is missing while he does nothing; answers with what stops it. */
  watch(): () => void {
    let touched = Date.now(), busy = false, next = 0;
    const touch = () => { touched = Date.now(); }, kinds = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    for (const kind of kinds) window.addEventListener(kind, touch, { capture: true, passive: true });
    const timer = setInterval(async () => {
      if (busy || document.hidden || Date.now() - touched < IDLE || Date.now() < next) return;
      busy = true;
      try {
        await this.load();
        const failed = new Set<number>();
        while (!document.hidden && Date.now() - touched >= IDLE) {
          const page = [...this.here].reverse().find((one) => !failed.has(one.id) && !this.#isFresh(one));
          if (!page) { next = Date.now() + RESTS; break; }
          if (!(await this.make(page.id))) failed.add(page.id);
        }
      } catch { next = Date.now() + RESTS; } finally { busy = false; }
    }, LOOKS);
    return () => { clearInterval(timer); for (const kind of kinds) window.removeEventListener(kind, touch, { capture: true }); };
  }
}
export const drawn = new Drawn();
