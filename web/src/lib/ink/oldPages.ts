/**
 * Pages nobody looks at are read, too, so that what was written on them is found: the one he just left, and the older ones one
 * by one, the newest first, while nothing else goes on.
 */
import { api } from "../api";
import type { CanvasDocument } from "../notesCanvas";
import { unread } from "./lines";
import { readLines, resting, type Kept } from "./read";

/** Nothing was pressed or moved for this long; how often it is looked. */
const IDLE = 20_000, LOOKS = 15_000, NOTHING = 300_000;
let touched = Date.now(), reading: Promise<unknown> = Promise.resolve();

/** Reads what is left to read of a page as it is saved. False when nobody could read now. */
async function whole(page: number, goesOn: () => boolean): Promise<boolean> {
  const none = new Set<string>();
  // A page of slides may hold many pictures' worth.
  for (let round = 0; round < 40; round++) {
    const [{ document: doc, revision }, kept] = await Promise.all([api<{ document: CanvasDocument; revision: number }>(`/notes/pages/${page}`), api<Kept>(`/notes/pages/${page}/hand`)]);
    if (!kept.on || kept.done) return true;
    const seen = new Set(doc.layers.flatMap((layer) => (layer.visible ? [layer.id] : []))), lines = unread(doc.elements.filter((e) => seen.has(e.layer)), kept.lines, { none });
    if (!lines.length) { await api(`/notes/pages/${page}/hand`, { lines: [], revision }); return true; }
    if (!goesOn()) return false;
    const answers = await readLines(lines, () => kept.signs, true);
    if (!answers) return false;
    await api(`/notes/pages/${page}/hand`, { lines: answers.map(({ said }) => said), revision: null });
  }
  return true;
}
/** One page after the other, each to its end unless something else goes on. */
export function readPage(page: number, goesOn: () => boolean = () => true): Promise<boolean> {
  const own = reading.then(() => whole(page, goesOn)).catch(() => false);
  reading = own;
  return own;
}

/** Reads the old pages as long as the app is open and left alone. Answers with what stops it. */
export function readOldPages(): () => void {
  const touch = () => { touched = Date.now(); }, idle = () => !document.hidden && Date.now() - touched > IDLE, kinds = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
  for (const kind of kinds) window.addEventListener(kind, touch, { capture: true, passive: true });
  let busy = false, next = 0;
  const again = () => { next = 0; };
  window.addEventListener("kitty:handwriting", again);
  const timer = setInterval(async () => {
    if (busy || resting() || Date.now() < next || !idle()) return;
    busy = true;
    try {
      const { page } = await api<{ page: number | null }>("/notes/hand/next");
      // Nothing is left, or the reading is off: what is written now is read where it is written.
      if (page === null) next = Date.now() + NOTHING; else await readPage(page, idle);
    } catch { /* Later. */ } finally { busy = false; }
  }, LOOKS);
  return () => { clearInterval(timer); window.removeEventListener("kitty:handwriting", again); for (const kind of kinds) window.removeEventListener(kind, touch, { capture: true }); };
}
