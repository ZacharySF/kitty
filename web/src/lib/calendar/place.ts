/** Where a thing stands on whatever page shows it, for the field that grows out of it. */
import type { Rect } from "./zoom.ts";

export type Place = {
  /** The page it opens over: how wide, and how far down it may reach. */
  readonly page: { w: number; h: number };
  /** The thing as it is drawn now, `solid` px of it without dots; null when no page in sight has it, or the page is hidden. Follows its changes. */
  home: () => (Rect & { solid: number }) | null;
  /** Lets everything under `over` step back whole, until the answer is called. */
  clear: (over: Rect) => () => void;
  /** Puts the focus back on it, or on the page when it is gone. */
  focus: () => void;
};

/** A row is as wide as its page: what grows out of it begins no wider than this. */
const WIDEST = 300;
/**
 * The place of what goes by `of` (its `data-event`) under `frame`. Where it stands more than once, `pressed` is the one
 * meant. `drawn` is read whenever its place is: whatever changes where things stand.
 */
export function placeOf(of: string, frame: HTMLElement, pressed: Element | null, page: () => { w: number; h: number }, drawn: () => unknown): Place {
  const things = () => [...frame.querySelectorAll<HTMLElement>("[data-event]")];
  const rectOf = (node: HTMLElement): Rect => {
    const { left, top } = frame.getBoundingClientRect(), box = node.getBoundingClientRect();
    return { x: box.left - left, y: box.top - top, w: Math.min(WIDEST, box.width), h: box.height };
  };
  const find = () => {
    const mine = things().filter((node) => node.dataset.event === of);
    return mine.find((node) => node === pressed) ?? mine[0];
  };
  return {
    get page() { return page(); },
    home: () => {
      drawn();
      const node = find();
      return node?.offsetWidth ? { ...rectOf(node), solid: Math.min(22, node.offsetHeight) } : null;
    },
    clear: ({ x, y, w, h }) => {
      drawn();
      const behind = things().filter((node) => {
        const at = rectOf(node), right = at.x + node.offsetWidth;
        return at.x < x + w + 4 && right > x - 4 && at.y < y + h + 6 && at.y + at.h > y - 2;
      });
      for (const node of behind) node.toggleAttribute("data-behind", node.inert = true);
      return () => { for (const node of behind) node.toggleAttribute("data-behind", node.inert = false); };
    },
    focus: () => (find()?.querySelector<HTMLElement>("button:not(.event-x)") ?? frame).focus({ preventScroll: true }),
  };
}
