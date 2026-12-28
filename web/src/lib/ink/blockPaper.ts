/** Blocks as what the pen writes on: ink keeps to a word of a block, or to the end of its text. */
import type { PageSync } from "../blockSync";
import { offsetOf, setCaret, textRange } from "../blockDom";
import { inkOf, placeOf, wordAt, type InkGroup } from "./pageInk";
import type { Paper } from "./pagePen";
import type { XY } from "./shapes";

const bodyOf = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-block-id="${id}"] .block-body`);
const wordsOf = (body: Element) => body.querySelector<HTMLElement>(".editable");

/** Where the ink of a group begins, in px of the window. */
export function originOf(body: HTMLElement, text: string, group: InkGroup): XY {
  const words = wordsOf(body), box = (words ?? body).getBoundingClientRect();
  if (group.below) return [box.left, box.bottom];
  if (!words || !group.word) return [box.left, box.top];
  const at = placeOf(text, group), word = textRange(words, at, at + 1).getClientRects()[0];
  return word ? [word.left, word.top] : [box.left, box.top];
}

/** `begin`: makes the first block of an empty page. */
export function blockPaper(root: HTMLElement, sync: PageSync, begin: () => Promise<void>): Paper {
  const doc = document, caretAt = (x: number, y: number) => {
    const range = doc.caretRangeFromPoint?.(x, y);
    const words = range && (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest<HTMLElement>("[data-editable]");
    return words ? { words, offset: offsetOf(words, range.startContainer, range.startOffset) } : null;
  };
  return {
    scale: 1,
    async under(x, y) {
      let bodies = [...root.querySelectorAll<HTMLElement>(".block-body")];
      if (!bodies.length) { await begin(); bodies = [...root.querySelectorAll<HTMLElement>(".block-body")]; }
      const away = (body: HTMLElement) => { const box = body.getBoundingClientRect(); return Math.max(box.top - y, y - box.bottom, 0); };
      let body = bodies[0];
      for (const one of bodies) if (away(one) < away(body)) body = one;
      const id = body?.closest<HTMLElement>("[data-block-id]")?.dataset.blockId;
      if (!id || !sync.local.has(id)) return null;
      const words = wordsOf(body), text = sync.local.get(id).text;
      if (!words) return { id, keeps: { at: 0, word: "" } };
      const box = words.getBoundingClientRect();
      if (y > box.bottom + 2) return { id, keeps: { at: 0, word: "", below: true } };
      const found = caretAt(Math.min(Math.max(x, box.left + 1), box.right - 1), Math.min(Math.max(y, box.top + 1), box.bottom - 1));
      return { id, keeps: wordAt(text, found?.words === words ? found.offset : 0) };
    },
    written: () => [...root.querySelectorAll<HTMLElement>(".page-ink")].flatMap((node) => node.closest<HTMLElement>("[data-block-id]")?.dataset.blockId ?? []),
    ink: (id) => (sync.local.has(id) ? inkOf(sync.local.get(id).properties) : []),
    origin(id, group) {
      const body = bodyOf(root, id);
      return body ? originOf(body, sync.local.get(id).text, group) : [0, 0];
    },
    write(ink) {
      const ops = [...ink].filter(([id]) => sync.local.has(id)).map(([id, groups]) => ({ op: "set" as const, id, props: { ink: groups.length ? groups : null } }));
      if (ops.length) sync.commit(ops);
    },
    tapped(x, y) {
      const found = caretAt(x, y);
      if (!found) { doc.elementFromPoint(x, y)?.closest("textarea")?.focus(); return; }
      found.words.focus({ preventScroll: true });
      setCaret(found.words, found.offset);
    },
  };
}
