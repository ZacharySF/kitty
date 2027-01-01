/** What all the words of a page share: the way from one to the next, and the way back. */

/** In `root`'s `onkeydown`: the arrows go from word to word, where the word itself has no use for them. */
export function walk(event: KeyboardEvent & { currentTarget: HTMLElement }) {
  const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
  if (!by || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const words = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-word]:not(:disabled)")].filter((word) => word.getClientRects().length);
  const at = words.indexOf(event.target as HTMLElement);
  if (at < 0) return;
  event.preventDefault();
  words[at + by]?.focus();
}

const done: (() => unknown)[] = [];
/** A change was made; `undo` makes it what it was. */
export function remember(undo: () => unknown) { done.push(undo); }
/** Another page: its changes are its own. */
export function forget() { done.length = 0; }
/** Takes the last change back; false where there is none. */
export function takeBack(): boolean {
  const undo = done.pop();
  void undo?.();
  return !!undo;
}
