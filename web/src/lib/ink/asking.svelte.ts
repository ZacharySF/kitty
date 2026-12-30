/**
 * He asks about a spot of the page: with a loop he holds still, with a tap of the pen's lower button, or from the menu of what
 * he picked. Rika answers right beside it, in his own hand once every sign of it is known from his pages, else in grey print;
 * a function draws its curve. All of it lies over the page and goes when he writes on; only a curve, or a line in his hand,
 * that he pulls onto the page stays, and says that it is Rika's. Notes.svelte owns the page, AskLayer.svelte draws this.
 */
import { api, ApiError, type TaskRecord } from "../api";
import { splitMath } from "../math/tex";
import { still } from "../motion";
import { awaitImport, base64 } from "../notes/importFile";
import { inkElement, isStroke, markBox, uid, type CanvasElement, type Viewport } from "../notesCanvas";
import { functionIn, linesOf, stepOf, windowOf, type Curve, type Fn, type Window } from "./curve";
import { LAVENDER, type Hand } from "./hand.svelte";
import { inHand, scriptOf, type Piece, type Script, type Sure, type Written } from "./letters";
import { heightOf, markOf, type Room } from "./marks";
import { marksOf } from "./lines";
import { STRIDE, type Samples } from "./samples";
import type { XY } from "./shapes";
import type { Slide } from "./slides";
import { loopedAt, nameOf, placeFor, pointedAt, spotOf, type Asked, type Place, type Size, type Spot } from "./spot";
import { strokesAt } from "./places";

export type Page = {
  id: () => number;
  /** What can be seen of it. */
  elements: () => readonly CanvasElement[];
  slides: () => readonly Slide[];
  view: () => Viewport;
  size: () => Size;
  /** The spot alone, as a picture. */
  picture: (spot: Spot) => Promise<Blob>;
  /** Draws these again. */
  again: (what: readonly CanvasElement[]) => void;
  /** Puts strokes on the page for good. */
  keep: (strokes: Omit<CanvasElement, "layer">[]) => void;
};
/** What Rika said; `failed`: the line that stands there instead of an answer, `to`: where a press on it leads. */
export type Answer = { result: string; says: string; failed?: true; to?: string };
const OFF: Answer = { result: "", says: "Handwriting is off", failed: true, to: "#settings/rika" };
/** A line in his hand: where it begins under the first one, in screen pixels. */
export type HandLine = Written & { y: number; size: number };

/** The size of a curve's picture, and how far what is said stands from what was asked. */
export const GRAPH = { w: 300, h: 230 };
const BESIDE = 26, GRAPHED = 44, WRITTEN = 30, FADES = 220;
/** A pulled number changes with every so many pixels; his own stands this faint under it, and what lies under an answer this. */
const STEP = 26, PULLED = 0.14, UNDER = 0.25;
/** How high a small letter of Rika's is in his hand, and of a result, in screen pixels. */
const LETTER = 17, RESULT = 30;

/** A function and what he made of its numbers. */
export class Graph {
  readonly curve: Curve;
  readonly window: Window;
  readonly asked: Asked;
  values = $state.raw<readonly number[]>([]);
  constructor(curve: Curve, asked: Asked) {
    this.curve = curve;
    this.asked = asked;
    this.values = curve.numbers.map(({ value }) => value);
    this.window = windowOf(curve.of(this.values));
  }
  readonly lines = $derived.by(() => this.#lines(this.curve.of(this.values)));
  /** The function a series stands for. */
  readonly other = $derived.by(() => (this.curve.stands ? this.#lines(this.curve.stands) : []));
  #lines = (f: Fn) => linesOf(f, this.window, GRAPH.w, GRAPH.h);
  /** The two axes, each with a tick at every step. */
  readonly axes = $derived.by((): { across: XY[][]; up: XY[][] } => {
    const { x0, x1, y0, y1 } = this.window, [zx, zy] = [Math.max(x0, Math.min(x1, 0)), Math.max(y0, Math.min(y1, 0))], sx = (x: number) => ((x - x0) / (x1 - x0)) * GRAPH.w, sy = (y: number) => GRAPH.h - ((y - y0) / (y1 - y0)) * GRAPH.h;
    const ticks = (from: number, to: number) => { const step = stepOf(to - from), out: number[] = []; for (let i = Math.ceil(from / step + 0.04); i * step < to - 0.04 * step; i++) if (i) out.push(i * step); return out; };
    const [x, y] = [sx(zx), sy(zy)];
    return { across: [[[0, y], [GRAPH.w, y]], ...ticks(x0, x1).map((at): XY[] => [[sx(at), y - 3], [sx(at), y + 3]])], up: [[[x, GRAPH.h], [x, 0]], ...ticks(y0, y1).map((at): XY[] => [[x - 3, sy(at)], [x + 3, sy(at)]])] };
  });
  /** Number `i`, `steps` further than it stands in the formula; one the function has no value for is passed by. */
  pull(i: number, steps: number) {
    const { value, places } = this.curve.numbers[i], unit = 10 ** -places, next = Math.max(value === 0 || places ? 0 : 1, Number((value + steps * unit).toFixed(places)));
    const values = this.values.map((own, at) => (at === i ? next : own)), f = this.curve.of(values), { x0, x1 } = this.window;
    if (next !== this.values[i] && Array.from({ length: 21 }, (_, k) => f(x0 + ((x1 - x0) * k) / 20)).some(Number.isFinite)) this.values = values;
  }
}

export class Question {
  readonly spot: Spot;
  /** The loop he drew, on the page; without one it was pointed at, or picked. */
  readonly loop: readonly XY[] | null;
  readonly width: number;
  answer = $state.raw<Answer | null>(null);
  hand = $state.raw<HandLine[] | null>(null);
  graph = $state.raw<Graph | null>(null);
  /** It is on its way out. */
  going = $state(false);
  /** Where the answer stands: chosen once, so it does not jump. */
  place = $state.raw<Place | null>(null);
  constructor(spot: Spot, loop: readonly XY[] | null, width: number) { this.spot = spot; this.loop = loop; this.width = width; }
}

/** What was asked and is still being answered: the same spot again waits for the same answer. */
const asking = new Map<string, Promise<Answer>>();
function answerOf(page: number, spot: string, picture: () => Promise<Blob>, reading: string): Promise<Answer> {
  const key = `${page} ${spot}`;
  let answer = asking.get(key);
  if (!answer) {
    answer = (async () => {
      const said = await api<{ answer?: Answer; task?: TaskRecord }>("/rika/hand/ask", { page, spot, picture: await base64(await picture()), reading });
      return said.answer ?? (await awaitImport<{ answer: Answer }>({ task: said.task! }, 150)).answer;
    })().catch((cause: unknown): Answer => ({ result: "", says: cause instanceof ApiError || cause instanceof Error ? cause.message : "No answer came.", failed: true })).finally(() => asking.delete(key));
    asking.set(key, answer);
  }
  return answer;
}

export class Asking {
  now = $state.raw<Question | null>(null);
  readonly #page: Page;
  readonly #hand: Hand;
  constructor(page: Page, hand: Hand) { this.#page = page; this.#hand = hand; }

  /** The pen's lower button was tapped in the air (`kitty:ask`, in the page's units). */
  listen(canvas: HTMLElement): () => void {
    const tapped = (event: Event) => { const { x, y } = (event as CustomEvent<{ x: number; y: number }>).detail; this.point([x, y]); };
    canvas.addEventListener("kitty:ask", tapped);
    return () => canvas.removeEventListener("kitty:ask", tapped);
  }
  /** Whether the pen, resting at the end of this line, asks about what it drew it around. */
  asks = (line: readonly XY[], fine: number) => this.#hand.on && !!loopedAt(line, this.#page.elements(), this.#hand.shown, fine);
  loop(line: readonly XY[], fine: number, width: number) {
    const spot = loopedAt(line, this.#page.elements(), this.#hand.shown, fine);
    if (spot) this.#ask(spot, line, width);
  }
  /** What lies under this point of the page. */
  point(at: readonly number[]) {
    this.letGo();
    const spot = pointedAt(at, this.#page.elements(), this.#hand.shown, this.#page.slides(), 1 / this.#page.view().zoom);
    if (!spot) return;
    if (this.#hand.on) { this.#ask(spot, null, 0, at); return; }
    // Whether it is on is known once the page's readings are here.
    if (this.#hand.of !== this.#page.id()) return;
    const question = new Question(spot, null, 0);
    question.answer = OFF;
    this.now = question;
  }
  picked(elements: readonly CanvasElement[]) {
    this.letGo();
    const his = elements.filter((e) => !e.by);
    if (this.#hand.on && his.length) this.#ask(spotOf(his, this.#hand.shown, this.#page.slides()), null, 0);
  }
  /** Where the dot stands until the answer is there. */
  dot = $state.raw<readonly number[]>([0, 0]);

  #ask(spot: Spot, loop: readonly XY[] | null, width: number, at?: readonly number[]) {
    this.letGo();
    const question = new Question(spot, loop, width), page = this.#page.id(), name = nameOf(spot);
    this.now = question;
    const last = loop?.[loop.length - 1];
    this.dot = at ?? last ?? [spot.room.r, (spot.room.t + spot.room.b) / 2];
    this.look();
    const letters = api<{ lines: Sure[] }>("/notes/hand/letters").then(({ lines }) => scriptOf(lines), () => null);
    void this.#answer(question, page, name, spot.reading, letters);
  }
  async #answer(question: Question, page: number, name: string, reading: string, letters: Promise<Script | null>) {
    const [answer, script] = await Promise.all([answerOf(page, name, () => this.#page.picture(question.spot), reading), letters]);
    if (this.now !== question || page !== this.#page.id()) return;
    question.hand = answer.failed || !script ? null : this.#written(answer, script, question);
    question.answer = answer;
  }
  /** The answer in his hand, line under line, or null as long as one of its signs is not known. */
  #written({ result, says }: Answer, script: Script, { spot }: Question): HandLine[] | null {
    const lines: HandLine[] = [], own = marksOf(spot.elements), tall = own.length ? heightOf(own) * this.#page.view().zoom : 40, size = Math.max(12, Math.min(LETTER, tall * 0.6)), wide = Math.max(280, Math.min(560, this.#page.size().w * 0.36));
    let y = 0;
    if (result) {
      const line = inHand(script, [{ tex: result }], (size * RESULT) / LETTER);
      if (!line) return null;
      lines.push({ ...line, y, size: (size * RESULT) / LETTER });
      y += Math.max(line.bottom + size * 1.9, 3.4 * size);
    }
    for (const sentence of sentencesOf(says)) for (let from = 0; from < sentence.length; ) {
      let to = from + 1, line = inHand(script, sentence.slice(from, to), size);
      for (; line && to < sentence.length; to++) { const more = inHand(script, sentence.slice(from, to + 1), size); if (!more) return null; if (more.w > wide) break; line = more; }
      if (!line) return null;
      lines.push({ ...line, y, size });
      y += 2.7 * size;
      from = to;
    }
    return lines.length ? lines : null;
  }

  /** The curve of what he asked about, once it is read; an open sign in it is asked first. */
  look() {
    const question = this.now;
    if (!question || question.going || question.graph) return;
    const spot = question.spot.elements.length ? spotOf(question.spot.elements, this.#hand.shown) : null;
    if (!spot?.formula) return;
    const curve = functionIn(spot.formula.parts), open = spot.formula.unsure[0];
    if (open) {
      const live = this.#hand.shown.flatMap(({ line }) => line.unsure).find((one) => one.strokes.join(" ") === open.strokes.join(" "));
      // Either way it is a function: then which one hangs on the sign.
      if (live && curve) this.#hand.asked = live;
      return;
    }
    if (curve) question.graph = new Graph(curve, spot.formula);
  }
  /** Finds the place for an answer of this size, once; a curve that comes later finds its own. */
  settle(size: Size, graphed: boolean) {
    const question = this.now;
    if (!question || (question.place && !graphed)) return;
    const { room, elements } = question.spot, view = this.#page.view(), box = question.loop ? markOf(question.loop as XY[]) : room, own = new Set(elements), onScreen = ({ l, t, r, b }: Room): Room => ({ l: l * view.zoom + view.x, t: t * view.zoom + view.y, r: r * view.zoom + view.x, b: b * view.zoom + view.y });
    const others = this.#page.elements().filter((e) => !own.has(e)).map((e) => { const { x, y, w, h } = markBox(e); return onScreen({ l: x, t: y, r: x + w, b: y + h }); });
    const place = placeFor(onScreen(box), size, this.#page.size(), others, graphed ? GRAPHED : question.hand ? WRITTEN : BESIDE);
    // Under a curve is room for the two lines that come later.
    if (graphed) place.y = Math.min(place.y - 7, this.#page.size().h - 76 - 60 - size.h / 2);
    // It stays with what it is about when the page moves.
    question.place = { ...place, x: (place.x - view.x) / view.zoom, y: (place.y - view.y) / view.zoom };
    const under = { l: place.x, t: place.y - size.h / 2, r: place.x + size.w, b: place.y + size.h / 2 };
    this.#dim(this.#page.elements().filter((e, i) => !own.has(e) && isStroke(e) && ((one) => one.l < under.r && one.r > under.l && one.t < under.b && one.b > under.t)(onScreen({ l: e.x, t: e.y, r: e.x + e.w, b: e.y + e.h }))));
  }
  /** Strokes an answer lies over, where the page has no room beside it. */
  #under = new Set<CanvasElement>();
  #dim(some: readonly CanvasElement[]) {
    const was = [...this.#under];
    this.#under = new Set(some);
    if (was.length || some.length) this.#page.again([...was, ...some]);
  }
  shade(e: CanvasElement): number {
    if (this.#under.has(e)) return UNDER;
    return this.#pulled.has(e.id) ? PULLED : 1;
  }
  #pulled = new Set<string>();

  // ── Pulling a number ────────────────────────────────────────────────────
  /** The numbers of the formula that can be pulled, each where it stands on the page. */
  readonly pulls = $derived.by(() => {
    const graph = this.now?.graph;
    if (!graph) return [];
    return graph.curve.numbers.flatMap((number, i) => {
      const of = strokesAt(graph.asked.placed, number.at, number.to);
      return of.length ? [{ i, strokes: of.map(({ id }) => id), room: markOf(of.flatMap((stroke) => stroke.line)) as Room, value: graph.values[i], changed: graph.values[i] !== number.value, text: graph.values[i].toFixed(number.places) }] : [];
    });
  });
  /** `up`: how far the pen went up since it took hold, in screen pixels; `from`: what stood there then. */
  pull(i: number, up: number, from: number) {
    const graph = this.now?.graph;
    if (!graph) return;
    const { value, places } = graph.curve.numbers[i];
    graph.pull(i, Math.round((from - value) * 10 ** places) + Math.round(up / STEP));
    const was = this.#pulled;
    this.#pulled = new Set(this.pulls.flatMap(({ changed, strokes }) => (changed ? strokes : [])));
    const turned = new Set([...was, ...this.#pulled].filter((id) => was.has(id) !== this.#pulled.has(id)));
    if (turned.size) this.#page.again(this.#page.elements().filter((e) => turned.has(e.id)));
  }

  // ── What stays ──────────────────────────────────────────────────────────
  /** The curve goes onto the page, its corner at `x`, `y` of the screen: strokes like his, that say they are Rika's. */
  keepGraph(x: number, y: number) {
    const graph = this.now?.graph;
    if (!graph) return;
    const within = (line: XY[]) => cutTo(line, GRAPH.w, GRAPH.h);
    this.#keep([...[...graph.axes.across, ...graph.axes.up].map((line) => ({ line, color: AXES, width: 1.1 })), ...graph.other.flatMap(within).map((line) => ({ line, color: GREY, width: 1.1 })), ...graph.lines.flatMap(within).map((line) => ({ line, color: LAVENDER, width: 2.2 }))]
      .map(({ line, ...pen }) => ({ ...pen, samples: Float32Array.from(line.flatMap(([px, py], i) => [px, py, 0.5 + (i % 2) / 512, 0, 0, i * 4])) })), x, y);
  }
  /** His lines go onto the page, the foot of the first at `y`. */
  keepHand(x: number, y: number) {
    const lines = this.now?.hand;
    if (lines) this.#keep(lines.flatMap((line) => line.strokes.map(({ samples }) => { const own = samples.slice(); for (let i = 1; i < own.length; i += STRIDE) own[i] += line.y; return { samples: own, color: LAVENDER, width: penFor(line.size) }; })), x, y);
  }
  #keep(strokes: { samples: Samples; color: string; width: number }[], x: number, y: number) {
    const { zoom, ...view } = this.#page.view(), group = uid(), at = Date.now();
    this.#page.keep(strokes.map(({ samples, color, width }, i) => {
      const own = samples.slice();
      for (let k = 0; k < own.length; k += STRIDE) { own[k] /= zoom; own[k + 1] /= zoom; }
      return inkElement({ id: uid(), kind: "pen", nib: "even", layer: "", color, fill: "none", width: Math.max(0.1, width / zoom), at: at + i, group, by: "rika" }, [(x - view.x) / zoom, (y - view.y) / zoom, 1], own, zoom);
    }));
    this.letGo(true);
  }

  /** What was said goes: he writes on, or pressed beside it. `once`: it is on the page now. */
  letGo(once = false) {
    const question = this.now;
    if (!question || question.going) return;
    question.going = true;
    const pulled = this.#pulled;
    this.#pulled = new Set();
    this.#dim([]);
    if (pulled.size) this.#page.again(this.#page.elements().filter((e) => pulled.has(e.id)));
    setTimeout(() => { if (this.now === question) this.now = null; }, once || still() ? 0 : FADES);
  }
}
/** The darkest grey that is drawn as it is on black: a darker ink would be turned light there (notesCanvas.ts, `displayColor`). */
const GREY = "#86868b", AXES = "#636366";
/** How broad the pen is for letters of this size. */
export const penFor = (size: number) => (size > 22 ? 3.6 : 2.55);

/** The pieces of a line that lie in its picture. */
function cutTo(line: readonly XY[], w: number, h: number): XY[][] {
  const out: XY[][] = [], edge = (a: XY, b: XY): XY => { const to = b[1] < 0 ? 0 : h, u = (to - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * u, to]; }, inside = ([, y]: XY) => y >= 0 && y <= h;
  let own: XY[] = [];
  line.forEach((p, i) => {
    const before = line[i - 1];
    if (inside(p)) { if (before && !inside(before)) own.push(edge(p, before)); own.push(p); } else if (before && inside(before)) { own.push(edge(before, p)); out.push(own); own = []; }
  });
  if (own.length) out.push(own);
  return out.filter((piece) => piece.length > 1);
}
/** What she says, a sentence a line and word by word: a formula in it is one word. His hand sets no full stop at the end of a line. */
export function sentencesOf(says: string): Piece[][] {
  const out: Piece[][] = [[]];
  for (const { kind, value } of splitMath(says)) {
    if (kind !== "text") { out[out.length - 1].push({ tex: value }); continue; }
    for (const word of value.split(/\s+/).filter(Boolean)) {
      const ends = /[.!?]$/.test(word), text = word.replace(/\.$/, "");
      if (text) out[out.length - 1].push({ text });
      if (ends) out.push([]);
    }
  }
  return out.filter((sentence) => sentence.length);
}
