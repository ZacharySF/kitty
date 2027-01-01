import { still } from "./motion";

/**
 * From page to page (owner, lab "between", A): the word pressed in the sidebar goes up and becomes the page's name, the page that
 * was there fades, the next one comes. Reached another way a page only fades. The next page is there from the first moment and
 * takes keys and presses; what goes is a picture of the old one, which nobody can touch. All of it is opacity and transform, played by the
 * engine, and nothing of it is left afterwards.
 */
const WALK = 320, GONE = 140, COMES = { delay: 90, duration: 200 };
/** A page whose code is still on its way may say its name this much later, in ms; the word waits where it was pressed. */
const LATE = 1000;
/** Quick at first, then it settles. */
const SETTLES = "cubic-bezier(0.215, 0.61, 0.355, 1)";

/** A word where it stands, and how it is set. */
type Word = { text: string; x: number; y: number; wide: number; high: number; font: string; space: string; transform: string; colour: string };
function wordOf(element: Element): Word {
  const range = document.createRange();
  range.selectNodeContents(element);
  const { x, y, width, height } = range.getBoundingClientRect(), { fontStyle, fontWeight, fontSize, fontFamily, letterSpacing, textTransform, color } = getComputedStyle(element);
  return { text: element.textContent!.trim(), x, y, wide: width, high: height, font: `${fontStyle} ${fontWeight} ${fontSize}/${height}px ${fontFamily}`, space: letterSpacing, transform: textTransform, colour: color };
}

/** The word on its way, and what it hides meanwhile: each name is seen once. */
let walker: HTMLElement | null = null;
/** What it says now: another page pressed on the way, this turns over into its name. */
let says: (() => Word) | null = null;
let hidden: Animation[] = [];
/** The page's name went into the sidebar and stays there as long as that is out. */
let inBar: Animation | null = null;

const hide = (element: Element, duration: number) => element.animate({ opacity: [0, 0] }, { duration, fill: "backwards" });
function drop() {
  walker?.remove();
  walker = says = null;
  for (const one of hidden) one.cancel();
  hidden = [];
}
const layerOf = (word: Word) => {
  const element = document.createElement("span");
  // Not as text: it is the name of nothing one could find or hear.
  element.dataset.word = word.text;
  Object.assign(element.style, { font: word.font, letterSpacing: word.space, textTransform: word.transform, color: word.colour });
  return element;
};
function host(layers: HTMLElement[]): HTMLElement {
  walker = Object.assign(document.createElement("div"), { className: "walking-word", ariaHidden: "true" });
  walker.append(...layers);
  (document.querySelector(".shell") ?? document.body).append(walker);
  return walker;
}
const at = ({ x, y }: { x: number; y: number }) => `translate(${x}px, ${y}px)`;
/** The word waits where it is. */
function stand(word: Word) {
  Object.assign(host([layerOf(word)]).style, { transform: at(word), width: `${word.wide}px`, height: `${word.high}px` });
  says = () => word;
}
/** Sends `from` to where `to` stands; on a page without a name to the caret, where it is gone. */
function walk(from: Word, to: Word | { x: number; y: number; high: number }): Promise<unknown> {
  // One that is on its way goes on from where it is.
  const on = walker && says?.(), box = walker?.getBoundingClientRect();
  walker?.remove();
  if (on) from = on;
  const start = on && box ? { ...on, x: box.x, y: box.y } : from;
  const named = "text" in to, end = named ? to : { ...to, x: to.x - start.wide, wide: start.wide };
  const layer = (word: Word, seen: Keyframe[]) => {
    const element = layerOf(word);
    element.animate({ transform: [start, end].map((at) => `scale(${at.wide / word.wide}, ${at.high / word.high})`) }, { duration: WALK, easing: SETTLES, fill: "both" });
    element.animate(seen, { duration: WALK, fill: "both" });
    return element;
  };
  // The same word in another weight covers itself; another word comes as the first goes.
  const same = named && to.text === from.text;
  const goes = (begin: number, over: number): Keyframe[] => [{ opacity: 1 }, { opacity: 1, offset: begin, easing: "ease-in-out" }, { opacity: 0, offset: over }, { opacity: 0 }];
  const comes = (begin: number, over: number): Keyframe[] => [{ opacity: 0 }, { opacity: 0, offset: begin, easing: "ease-in-out" }, { opacity: 1, offset: over }, { opacity: 1 }];
  const layers = [layer(from, !named ? goes(0.4, 0.99) : same ? goes(0.45, 0.99) : goes(0.1, 0.6))];
  if (named) layers.push(layer(to, same ? comes(0.01, 0.55) : comes(0.1, 0.6)));
  const mine = host(layers), way = mine.animate({ transform: [at(start), at(end)] }, { duration: WALK, easing: SETTLES, fill: "both" });
  says = () => {
    const { progress } = way.effect!.getComputedTiming(), share = progress ?? 1, more = named && share > 0.5 ? to : from;
    return { ...more, wide: start.wide + (end.wide - start.wide) * share, high: start.high + (end.high - start.high) * share };
  };
  return way.finished.then(() => { if (walker === mine) drop(); }, () => {});
}

/** The element that says the name of the page in `view`, once it is drawn; Home has none. */
const nameIn = (view: Element) => view.getAttribute("data-view") === "today" ? null : [...view.querySelectorAll("[data-calls-sidebar]")].find((one) => one.getClientRects().length) ?? null;
/** Where the word goes on Home: to the left of the caret. */
function caretIn(view: Element) {
  const box = view.querySelector(".stand .line")?.getBoundingClientRect();
  return box ? { x: box.x - 6, y: box.y + 20, high: 20 } : null;
}

/** What of a picture of a page would do something by itself. */
const ALIVE = "iframe, object, embed, video, audio, script";
/** A picture of `main` as it is now, over it, to fade. */
function picture(main: HTMLElement, view: HTMLElement): HTMLElement {
  const { left, top, width, height } = main.getBoundingClientRect();
  const shell = main.cloneNode(false) as HTMLElement, copy = view.cloneNode(true) as HTMLElement;
  const before = view.querySelectorAll<HTMLElement>("*"), after = copy.querySelectorAll<HTMLElement>("*"), gone: Element[] = [], rolled: [HTMLElement, number, number][] = [];
  before.forEach((one, i) => {
    const twin = after[i];
    if (one.scrollTop || one.scrollLeft) rolled.push([twin, one.scrollLeft, one.scrollTop]);
    if (one instanceof HTMLCanvasElement) { if (one.width && one.height) (twin as HTMLCanvasElement).getContext("2d")?.drawImage(one, 0, 0); }
    // An element of a module's own, or a page in a frame, would begin anew.
    else if (one.matches(ALIVE) || one.localName.includes("-")) gone.push(twin);
    // A second radio button of a group would take the mark from the first.
    else if (one instanceof HTMLInputElement) twin.removeAttribute("name");
    if (one.id && !(one instanceof SVGElement)) twin.removeAttribute("id");
  });
  for (const one of gone) one.remove();
  for (const one of [shell, copy]) one.removeAttribute("id");
  shell.classList.add("page-goes");
  shell.inert = true;
  shell.ariaHidden = "true";
  Object.assign(shell.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  shell.append(copy);
  main.parentElement!.append(shell);
  for (const [one, x, y] of rolled) one.scrollTo(x, y);
  return shell;
}

/**
 * The page is about to change, and what is drawn is still the old one. `pressed` is the word in the sidebar that was pressed.
 * Answers with what to do once the next page stands, with the element it is in.
 */
export function changePage(main: HTMLElement, view: HTMLElement, pressed: Element | null, barStays: boolean): ((next: HTMLElement) => void) | null {
  if (still() || document.hidden) { rest(); return null; }
  const word = pressed && wordOf(pressed), seen = Number(getComputedStyle(view).opacity);
  const old = picture(main, view);
  if (inBar) { const name = nameIn(old.firstElementChild!); if (name instanceof HTMLElement) name.style.opacity = "0"; }
  inBar?.cancel();
  inBar = null;
  void old.animate({ opacity: [seen, 0] }, { duration: GONE, easing: "ease-in-out", fill: "forwards" }).finished.finally(() => old.remove());
  return (next) => {
    for (const one of next.getAnimations()) one.cancel();
    next.animate({ opacity: [0, 1] }, { ...COMES, easing: "ease-in-out", fill: "backwards" });
    if (!word) { drop(); return; }
    const since = performance.now();
    /** Sends it to `name`, and after that when the name moves: a page puts its list's button before it once it has loaded. */
    const go = (to: Word | { x: number; y: number; high: number }, name: Element | null) => {
      const hides = [name && hide(name, WALK), !barStays && hide(pressed!, WALK)].filter((one): one is Animation => !!one);
      void walk(word, to);
      for (const one of hidden) one.cancel();
      hidden = hides;
      const mine = walker;
      if (name) requestAnimationFrame(function follow() {
        if (walker !== mine) return;
        const now = wordOf(name);
        if (Math.abs(now.x - to.x) >= 1) go(now, name);
        else requestAnimationFrame(follow);
      });
    };
    (function find() {
      const name = nameIn(next), to = name ? wordOf(name) : next.getAttribute("data-view") === "today" ? caretIn(next) : null;
      if (to) return go(to, name);
      if (performance.now() - since > LATE || !next.isConnected) return drop();
      if (!walker) {
        stand(word);
        if (!barStays) hidden = [hide(pressed!, LATE)];
      }
      requestAnimationFrame(find);
    })();
  };
}

/** The sidebar comes because the page's name was pressed: the name goes into its row, and back up when the bar goes. `left` is where the bar stands when it is out. */
export function nameToBar(view: HTMLElement, bar: HTMLElement, left: number, out: boolean) {
  const name = nameIn(view), label = bar.querySelector('[aria-current="page"] .label');
  if (!out && !inBar) return;
  if (still() || !name || !label) return rest();
  const row = wordOf(label), title = wordOf(name);
  // It may be on its way: where its word stands once it is out.
  row.x += left - bar.getBoundingClientRect().x;
  inBar?.cancel();
  inBar = out ? name.animate({ opacity: [0, 0] }, { duration: 1, fill: "forwards" }) : null;
  const hides = [out ? hide(label, WALK) : hide(name, WALK)];
  void walk(out ? title : row, out ? row : title);
  for (const one of hidden) one.cancel();
  hidden = hides;
}
/** Everything stands where it belongs. */
function rest() {
  drop();
  inBar?.cancel();
  inBar = null;
}
