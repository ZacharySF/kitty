/**
 * A formula in print, laid over the handwriting it was read from and as large as that: what each of its signs looks like and
 * where, so that the strokes of a sign can bend into it.
 */
import { setTex } from "../math/tex";
import { dabsOf } from "./held";
import { inked, printed, type Part } from "./formula";
import { LEVELS } from "./inks";
import type { Room } from "./marks";
import { ROW, type Dabs } from "./nibs";
import type { Placed } from "./places";
import type { XY } from "./shapes";
import type { CanvasElement } from "../notesCanvas";

/** One sign of the print, in the page's units. */
type Glyph = { part: Part | null; box: Room; paint: (pen: CanvasRenderingContext2D) => void };
export type Print = { glyphs: Glyph[] };

const fontOf = (node: Element) => { const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(node); return `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`; };
/** How large the print stands in the room of the handwriting. */
const FILLS = 0.9;
/** Sets `parts` in the middle of `room`; null when they cannot be set. */
export async function setOver(parts: Part[], room: Room): Promise<Print | null> {
  const own = [...inked(parts)], names = new Map(own.map((part, i) => [part, `hand-${i}`]));
  const probe = document.createElement("div");
  probe.style.cssText = "position: absolute; left: 0; top: 0; visibility: hidden; white-space: nowrap; font-size: 40px; line-height: 1; pointer-events: none";
  probe.innerHTML = setTex(printed(parts, (part) => names.get(part)!));
  document.body.append(probe);
  try {
    const set = probe.firstElementChild as HTMLElement | null;
    if (!set || set.classList.contains("katex-error")) return null;
    // The first formula of all waits for its letters; `fonts.ready` is not enough in WebKit, which begins to load them later.
    const texts = document.createTreeWalker(probe, NodeFilter.SHOW_TEXT), fonts = new Set<string>();
    while (texts.nextNode()) fonts.add(fontOf(texts.currentNode.parentElement!));
    await Promise.all([...fonts].map((font) => document.fonts.load(font)));
    set.style.fontSize = "40px";
    const first = probe.getBoundingClientRect();
    if (!first.width || !first.height) return null;
    const [w, h] = [room.r - room.l, room.b - room.t], size = 40 * Math.min(w / first.width, h / first.height) * FILLS;
    set.style.fontSize = `${size}px`;
    const whole = probe.getBoundingClientRect(), [ox, oy] = [(room.l + room.r) / 2 - whole.left - whole.width / 2, (room.t + room.b) / 2 - whole.top - whole.height / 2];
    const at = (rect: DOMRect): Room => ({ l: rect.left + ox, t: rect.top + oy, r: rect.right + ox, b: rect.bottom + oy });
    const partOf = (node: Element | null) => { const name = node?.closest('[class*="hand-"]')?.className.match(/hand-(\d+)/)?.[1]; return name ? own[Number(name)] : null; };
    const glyphs: Glyph[] = [], walk = document.createTreeWalker(probe, NodeFilter.SHOW_TEXT);
    for (let node; (node = walk.nextNode() as Text | null); ) {
      const parent = node.parentElement!;
      if (parent.closest(".vlist-s")) continue;
      const foot = document.createElement("span");
      foot.style.cssText = "display: inline-block; width: 0; height: 0";
      parent.insertBefore(foot, node);
      const y = foot.getBoundingClientRect().bottom + oy, font = fontOf(parent), part = partOf(parent);
      foot.remove();
      for (let i = 0; i < node.length; ) {
        const sign = String.fromCodePoint(node.data.codePointAt(i)!), range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, (i += sign.length));
        if (!/[^\s\u200b]/u.test(sign)) continue;
        const box = at(range.getBoundingClientRect());
        glyphs.push({ part, box, paint: (pen) => { pen.font = font; pen.fillText(sign, box.l, y); } });
      }
    }
    for (const line of probe.querySelectorAll(".frac-line, .overline-line, .underline-line")) {
      const box = at(line.getBoundingClientRect()), high = Math.max(box.b - box.t, size * 0.04);
      glyphs.push({ part: partOf(line), box: { ...box, b: box.t + high }, paint: (pen) => pen.fillRect(box.l, box.t, box.r - box.l, high) });
    }
    for (const svg of probe.querySelectorAll("svg")) {
      const box = at(svg.parentElement!.getBoundingClientRect()), drawn = svg.getBoundingClientRect(), { x, y, width: wide, height: high } = svg.viewBox.baseVal, scale = Math.max(drawn.width / wide, drawn.height / high);
      const side = svg.getAttribute("preserveAspectRatio") ?? "", left = drawn.left + ox + (side.startsWith("xMax") ? drawn.width - wide * scale : side.startsWith("xMid") ? (drawn.width - wide * scale) / 2 : 0);
      const paths = [...svg.querySelectorAll("path")].map((path) => new Path2D(path.getAttribute("d") ?? ""));
      glyphs.push({ part: partOf(svg), box, paint: (pen) => {
        pen.save();
        pen.beginPath();
        pen.rect(box.l, box.t, box.r - box.l, box.b - box.t);
        pen.clip();
        pen.transform(scale, 0, 0, scale, left - x * scale, box.t - y * scale);
        for (const path of paths) pen.fill(path);
        pen.restore();
      } });
    }
    return glyphs.length ? { glyphs } : null;
  } finally {
    probe.remove();
  }
}

/** Points all over the ink of some signs. */
function inkOf(glyphs: Glyph[], pen: CanvasRenderingContext2D): XY[] {
  const out: XY[] = [];
  for (const { box, paint } of glyphs) {
    const past = 0.25 * (box.b - box.t), [l, t] = [box.l - past, box.t - past], [wide, high] = [box.r - box.l + 2 * past, box.b - box.t + 2 * past], scale = 56 / Math.max(1, Math.min(high, 400)), [w, h] = [Math.max(1, Math.min(900, Math.ceil(wide * scale))), Math.max(1, Math.ceil(high * scale))];
    if (pen.canvas.width < w || pen.canvas.height < h) Object.assign(pen.canvas, { width: Math.max(w, pen.canvas.width), height: Math.max(h, pen.canvas.height) });
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, w, h);
    pen.setTransform(scale, 0, 0, scale, -l * scale, -t * scale);
    pen.fillStyle = "#fff";
    paint(pen);
    const { data } = pen.getImageData(0, 0, w, h);
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (data[(y * w + x) * 4 + 3] > 128) out.push([x / scale + l, y / scale + t]);
  }
  return out;
}

/** A stroke on its way: its dabs as it was written, on the page, and where each of them goes. */
export type Bend = { e: CanvasElement; dabs: Dabs; to: Float32Array };
/** Where every stroke of the formula goes in the print: into its own sign; one that belongs to none, to the nearest ink. */
export function bendsOf(strokes: readonly CanvasElement[], placed: readonly Placed[], print: Print): Bend[] {
  const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!, out: Bend[] = [], home = new Map<string, Placed>();
  for (const one of placed) for (const stroke of one.of) home.set(stroke.id, one);
  const inks = new Map<Placed | null, XY[]>(), inkFor = (one: Placed | null): XY[] => {
    let ink = inks.get(one);
    if (!ink) {
      const own = one ? print.glyphs.filter((glyph) => glyph.part === one.part) : print.glyphs;
      inks.set(one, (ink = one && !own.length ? inkFor(null) : inkOf(own, pen)));
    }
    return ink;
  };
  const whole = roomIn(print.glyphs.map(({ box }) => [[box.l, box.t], [box.r, box.b]] as XY[]).flat()), all = strokes.map((e) => ({ e, dabs: onPage(e) }));
  const roomOf = (some: typeof all) => roomIn(some.flatMap(({ dabs }) => Array.from({ length: dabs.length / ROW }, (_, i): XY => [dabs[i * ROW], dabs[i * ROW + 1]])));
  for (const { e, dabs } of all) {
    const one = home.get(e.id) ?? null, ink = inkFor(one), from = roomOf(one ? all.filter((other) => home.get(other.e.id) === one) : all), into = one && ink !== inks.get(null) ? roomIn(ink) : whole;
    const [sx, sy] = [(into.r - into.l) / Math.max(1, from.r - from.l), (into.b - into.t) / Math.max(1, from.b - from.t)], n = dabs.length / ROW, to = new Float32Array(2 * n);
    for (let i = 0; i < n; i++) {
      const [x, y] = [into.l + (dabs[i * ROW] - from.l) * sx, into.t + (dabs[i * ROW + 1] - from.t) * sy];
      let near = 0, least = Infinity;
      for (let k = 0; k < ink.length; k++) { const d = (ink[k][0] - x) ** 2 + (ink[k][1] - y) ** 2; if (d < least) { least = d; near = k; } }
      to[2 * i] = ink.length ? ink[near][0] : x;
      to[2 * i + 1] = ink.length ? ink[near][1] : y;
    }
    for (let pass = 0; pass < 2; pass++) for (let i = 1, x = to[0], y = to[1]; i < n - 1; i++) {
      const [ownX, ownY] = [to[2 * i], to[2 * i + 1]];
      to[2 * i] = (x + 2 * ownX + to[2 * i + 2]) / 4;
      to[2 * i + 1] = (y + 2 * ownY + to[2 * i + 3]) / 4;
      [x, y] = [ownX, ownY];
    }
    out.push({ e, dabs, to });
  }
  return out;
}
function roomIn(points: XY[]): Room {
  const room = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
  for (const [x, y] of points) { room.l = Math.min(room.l, x); room.t = Math.min(room.t, y); room.r = Math.max(room.r, x); room.b = Math.max(room.b, y); }
  return room;
}
/** The dabs of a stroke where they lie on the page. */
function onPage(e: CanvasElement): Dabs {
  const own = e.ink ? dabsOf(e.ink, e.nib ?? "fountain", e.width) : (e.points ?? []).flatMap(([x, y]) => [x, y, e.width / 2, LEVELS - 1]), dabs = own.slice();
  for (let i = 0; i < dabs.length; i += ROW) { dabs[i] += e.x; dabs[i + 1] += e.y; }
  return dabs;
}
