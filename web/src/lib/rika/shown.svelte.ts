/**
 * Rika shows instead of saying (owner, lab "rika-talks", A): the place that answers comes up, everything on it goes dark but
 * what answers, and the question stands small at the foot. The core names the place and the things on it
 * (kitty.core.rika.show_tools); this finds them on the page by those names, whichever page it is. Shown.svelte draws the dark
 * over the page, so no page knows of it; App.svelte brings the page and leads back.
 */
export type Place = { at: string; lit: string[]; names?: Record<string, string> };
/** Where something stands in the window; a day of the month, which has no names of its own, also says what is on it. */
export type Box = { x: number; y: number; w: number; h: number; r: number; /** More of it that stays lit, as the outline of a path. */ more?: string; day?: { date: number; name: string } };
type Now = { question: string; boxes: Box[]; dark: boolean };

/** So long a page that is still loading is waited for, and one that lacks some of what answers, in ms. */
const READY = 8000, REST = 1500;
/** Room around a line or a box of a drawing, which has no edge of its own. */
const AROUND = 8;
/** How each page names its things. */
const WHERE: Record<string, (id: string) => string> = {
  event: (id) => `[data-event=${JSON.stringify(id)}]`,
  task: (id) => `[data-event=${JSON.stringify(`task ${id}`)}]`,
  day: (id) => `[data-date=${JSON.stringify(id)}]`,
  block: (id) => `[data-block-id=${JSON.stringify(id)}]`,
  job: (id) => `[data-job-id=${JSON.stringify(id)}]`,
};
const split = (name: string) => { const at = name.indexOf(" "); return [name.slice(0, at), name.slice(at + 1)]; };
const frame = () => new Promise(requestAnimationFrame);

/** What can be seen of an element: what scrolls inside the page cuts it off. Of a line of text only its words are meant. */
function boxOf(element: Element): Box | null {
  let { left, top, right, bottom } = element.getBoundingClientRect(), radius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
  const words = element.querySelector(":scope[data-block-id] [contenteditable]");
  if (words?.textContent) {
    const range = document.createRange();
    range.selectNodeContents(words);
    ({ left, top, right, bottom } = range.getBoundingClientRect());
    [left, top, right, bottom, radius] = [left - AROUND, top - AROUND / 2, right + AROUND, bottom + AROUND / 2, AROUND];
  }
  for (let over = element.parentElement; over && over !== document.body; over = over.parentElement) {
    if (getComputedStyle(over).overflow === "visible") continue;
    const edge = over.getBoundingClientRect();
    [left, top, right, bottom] = [Math.max(left, edge.left), Math.max(top, edge.top), Math.min(right, edge.right), Math.min(bottom, edge.bottom)];
  }
  // Whole pixels: nothing of its neighbour stays lit with it.
  [left, top, right, bottom] = [Math.round(left), Math.round(top), Math.floor(right), Math.floor(bottom)];
  return right - left > 1 && bottom - top > 1 ? { x: left, y: top, w: right - left, h: bottom - top, r: radius } : null;
}

class Shown {
  /** What she has to show, until the window takes it. */
  asked = $state.raw<(Place & { question: string }) | null>(null);
  /** What is shown now: the question stands, and once all is found the page is dark around the boxes. */
  now = $state.raw<Now | null>(null);
  /** The names of what stays lit. */
  lit = $state.raw<string[]>([]);
  /** What a page of Notes has to bring into sight: its drawing has no elements to look for. */
  page = $state.raw<{ page: number; lit: string[] } | null>(null);
  /** What is drawn and not an element, here or on Track's river: where one of them stands in the window. */
  spot: ((name: string) => Omit<Box, "r"> | null) | null = null;
  #names: Record<string, string> = {};
  #watch: (() => void) | null = null;
  #over: (back: boolean) => void = () => {};

  /** The question goes to the foot. The promise is kept when he goes on: true where Escape leads him back. */
  begin({ question, lit, names = {} }: Place & { question: string }): Promise<boolean> {
    this.now = { question, boxes: [], dark: false };
    this.lit = lit;
    this.#names = names;
    return new Promise((resolve) => { this.#over = resolve; });
  }

  /** Waits for what answers, brings it into sight, and goes dark around it. Nothing of it there: the page stays lit. */
  async light(pane: HTMLElement): Promise<void> {
    const began = performance.now(), past = (ms: number) => performance.now() - began > ms;
    const found = (name: string) => this.#elements(pane, name).length > 0 || !!this.spot?.(name);
    while (this.now && !past(READY)) {
      // A page that is the answer itself only has to stand.
      if (!this.lit.length ? pane.querySelector("[data-block-id], canvas[data-ink]") : this.lit.every(found) || (past(REST) && this.lit.some(found))) break;
      await frame();
    }
    const first = this.lit.flatMap((name) => this.#elements(pane, name))[0];
    if (first && !this.#whole(first)) first.scrollIntoView({ block: "center" });
    // A page that was only just laid out may still settle.
    let boxes = this.#boxes(pane);
    for (let same = 0; same < 2 && this.now && !past(READY);) {
      await frame();
      const next = this.#boxes(pane);
      same = JSON.stringify(next) === JSON.stringify(boxes) ? same + 1 : 0;
      boxes = next;
    }
    if (!this.now) return;
    if (!boxes.length) return this.end(false);
    this.now = { ...this.now, boxes, dark: true };
    let waits = 0;
    const again = () => { cancelAnimationFrame(waits); waits = requestAnimationFrame(() => { if (this.now?.dark) this.now = { ...this.now, boxes: this.#boxes(pane) }; }); };
    const changes = new MutationObserver(again), size = new ResizeObserver(again);
    changes.observe(pane, { childList: true, subtree: true });
    size.observe(pane);
    window.addEventListener("scroll", again, true);
    this.#watch = () => { cancelAnimationFrame(waits); changes.disconnect(); size.disconnect(); window.removeEventListener("scroll", again, true); };
  }

  /** All is lit again and the page is an ordinary one. */
  end(back: boolean): void {
    this.#watch?.();
    this.#watch = this.spot = null;
    this.now = this.page = null;
    this.#over(back);
  }

  #elements(pane: HTMLElement, name: string): Element[] {
    const [kind, id] = split(name);
    return WHERE[kind] ? [...pane.querySelectorAll(WHERE[kind](id))].filter((one) => one.getClientRects().length) : [];
  }
  #whole(element: Element): boolean {
    const box = boxOf(element), { width, height } = element.getBoundingClientRect();
    return !!box && box.w > width - 2 && box.h > height - 2;
  }
  #boxes(pane: HTMLElement): Box[] {
    return this.lit.flatMap((name) => {
      const drawn = this.spot?.(name);
      if (drawn?.more) return [{ ...drawn, r: AROUND }];
      if (drawn) return [{ x: drawn.x - AROUND, y: drawn.y - AROUND, w: drawn.w + 2 * AROUND, h: drawn.h + 2 * AROUND, r: AROUND }];
      const day = this.#names[name] && { date: Number(name.slice(-2)), name: this.#names[name] };
      return this.#elements(pane, name).flatMap((one) => { const box = boxOf(one); return box ? [day ? { ...box, day } : box] : []; });
    });
  }
}
export const shown = new Shown();
