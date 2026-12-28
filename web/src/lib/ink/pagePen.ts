/** The pen on written text: it writes over the words, and what it wrote keeps to them (pageInk.ts). A tap is still a click. */
import { tick } from "svelte";
import { strokeHit } from "../mapInk";
import { chosen } from "./chosen.svelte";
import { strikes } from "./cut";
import { lineOf } from "./held";
import { PRESSED } from "./nativePen";
import { close, groupBox, type InkGroup, type PlacedStroke } from "./pageInk";
import { pressOf, samplesOf } from "./press";
import { boundsOf, moved, pack, scaleFor } from "./samples";
import type { XY } from "./shapes";
import { Writing } from "./writing";

/** What is written on: things that each keep ink, by id. Points and boxes are in px of the window. */
export interface Paper {
  /** What lies at the middle of a stroke, and what of it the ink keeps to. */
  under(x: number, y: number): Promise<{ id: string; keeps: Omit<InkGroup, "strokes"> } | null>;
  written(): string[];
  ink(id: string): InkGroup[];
  origin(id: string, group: InkGroup): XY;
  /** Pixels to one of the ink's own. */
  readonly scale: number;
  write(ink: Map<string, InkGroup[]>): void;
  /** Puts the caret there. */
  tapped(x: number, y: number): void;
}
const WIDTH = 2.4, MARKER = 15, ERASER = 9;
/** A tap this soon after a stroke, in ms, and this near to it, in px, is the dot of an i. */
const DOT = 1200, NEAR = 90;

/** Makes `root` something the pen writes on. */
export function penOn(root: HTMLElement, paper: Paper): () => void {
  let writing: Writing | null = null, erasing: Map<string, InkGroup[]> | null = null, moving: number | null = null, press: PointerEvent | null = null;
  let last = { time: -Infinity, x: 0, y: 0 }, typed = false, frame = 0;
  const undo: Map<string, InkGroup[]>[] = [], redo: Map<string, InkGroup[]>[] = [];
  let origins = new Map<InkGroup, XY>();
  const origin = (id: string, group: InkGroup) => { let at = origins.get(group); if (!at) origins.set(group, (at = paper.origin(id, group))); return at; };

  // Over everything the text can be in; a dialog is above the page.
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:fixed;inset:0;z-index:90;pointer-events:none";
  const scroller = () => { let node: HTMLElement | null = root; while (node && !(node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY))) node = node.parentElement; return node; };

  function show() {
    frame = 0;
    if (!writing) return;
    const box = canvas.getBoundingClientRect();
    writing.paint({ x: -box.left, y: -box.top, zoom: 1 }, window.devicePixelRatio || 1);
  }
  function write(event: PointerEvent, marks: boolean) {
    const k = paper.scale;
    const ratio = window.devicePixelRatio || 1, style = getComputedStyle(root);
    (root.closest("dialog") ?? document.body).append(canvas);
    canvas.style.width = `${window.innerWidth}px`;
    canvas.style.height = `${window.innerHeight}px`;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    writing = new Writing(canvas, marks ? { nib: "marker", width: MARKER * k, color: style.getPropertyValue("--accent").trim() } : { nib: chosen.nib, width: WIDTH * k, color: style.color }, 1, event,
      (sample) => [sample.clientX, sample.clientY], () => { frame ||= requestAnimationFrame(show); });
  }
  function change(next: Map<string, InkGroup[]>, back: Map<string, InkGroup[]> | null) {
    if (back) { undo.push(back); redo.length = 0; typed = false; }
    origins = new Map();
    paper.write(next);
  }
  /** Takes away the strokes `gone` names. */
  function drop(gone: (stroke: PlacedStroke, at: XY) => boolean): Map<string, InkGroup[]> {
    const next = new Map<string, InkGroup[]>();
    for (const id of paper.written()) {
      const ink = paper.ink(id);
      const left = ink.map((group) => { const [x, y] = origin(id, group), strokes = group.strokes.filter((stroke) => !gone(stroke, [x + stroke.x * paper.scale, y + stroke.y * paper.scale])); return strokes.length === group.strokes.length ? group : { ...group, strokes }; });
      if (left.some((group, i) => group !== ink[i])) next.set(id, left.filter((group) => group.strokes.length));
    }
    return next;
  }
  const kept = (ids: Iterable<string>) => new Map([...ids].map((id) => [id, paper.ink(id)]));

  async function dry(event: PointerEvent) {
    const wet = writing!, { start: [x, y], stroke } = wet, { samples, scribbled, tap } = wet.end(event), began = press!;
    writing = press = null;
    const k = paper.scale, own = k === 1 ? samples : moved(samples, 0, 0, 1 / k, 1 / k), box = boundsOf(samples), now = performance.now(), dot = now - last.time < DOT && Math.hypot(x - last.x, y - last.y) < NEAR;
    if (tap && !dot) {
      wet.clear();
      canvas.remove();
      paper.tapped(event.clientX, event.clientY);
      // The desktop's pen gives no click of its own there.
      if (!event.isTrusted) began.target?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, clientX: event.clientX, clientY: event.clientY }));
      return;
    }
    last = { time: now, x: event.clientX, y: event.clientY };
    const struck = scribbled ? drop(({ ink }, at) => strikes(own, lineOf(ink), (at[0] - x) / k, (at[1] - y) / k)) : null;
    if (struck?.size) change(struck, kept(struck.keys()));
    else {
      const on = await paper.under(x + box.x + box.w / 2, y + box.y + box.h / 2);
      if (on) {
        const ink = paper.ink(on.id), about = { x: x + box.x, y: y + box.y, w: box.w, h: box.h };
        const near = ink.find((group) => !group.below === !on.keeps.below && close(about, shifted(groupBox(group.strokes), origin(on.id, group))));
        const group = near ?? { ...on.keeps, strokes: [] }, [left, top] = origin(on.id, group);
        const next = { ...group, strokes: [...group.strokes, { ink: pack(own, scaleFor(k)), nib: stroke.nib, width: stroke.width / k, x: Math.round(((x - left) / k) * 10) / 10, y: Math.round(((y - top) / k) * 10) / 10 }] };
        change(new Map([[on.id, near ? ink.map((one) => (one === near ? next : one)) : [...ink, next]]]), new Map([[on.id, ink]]));
      }
    }
    // In the same picture the wet line goes and the dry one comes.
    await tick();
    wet.clear();
    if (!writing) canvas.remove();
  }
  const shifted = (box: { x: number; y: number; w: number; h: number }, [x, y]: XY) => ({ x: box.x * paper.scale + x, y: box.y * paper.scale + y, w: box.w * paper.scale, h: box.h * paper.scale });

  function rub(event: PointerEvent) {
    for (const { clientX: x, clientY: y } of samplesOf(event)) {
      const left = drop(({ ink, width }, at) => strokeHit(lineOf(ink), [(x - at[0]) / paper.scale, (y - at[1]) / paper.scale], ERASER / paper.scale + width / 2));
      if (!left.size) continue;
      for (const id of left.keys()) if (!erasing!.has(id)) erasing!.set(id, paper.ink(id));
      change(left, null);
    }
  }
  function down(event: PointerEvent) {
    if (event.pointerType !== "pen" || (event.target as Element).closest(PRESSED)) return;
    event.preventDefault();
    event.stopPropagation();
    press = event;
    origins = new Map();
    const does = pressOf(event, false);
    if (does === "erase") { erasing = new Map(); rub(event); }
    else if (does === "pan") moving = event.clientY;
    else write(event, does === "lasso");
  }
  function move(event: PointerEvent) {
    if (event.pointerType !== "pen") return;
    // Before the pen comes down, so that it does not scroll the text it writes on.
    if (!press) { root.style.touchAction = "none"; return; }
    event.stopPropagation();
    if (writing) writing.move(event);
    else if (erasing) rub(event);
    else if (moving !== null) { scroller()?.scrollBy(0, moving - event.clientY); moving = event.clientY; }
  }
  function up(event: PointerEvent) {
    if (event.pointerType !== "pen") return;
    if (!press) { if (event.type === "pointerout") root.style.touchAction = ""; return; }
    if (event.type === "pointerout") return;
    event.stopPropagation();
    if (writing) { void dry(event.type === "pointercancel" ? press : event); return; }
    if (erasing?.size) { undo.push(erasing); redo.length = 0; typed = false; }
    erasing = press = moving = null;
  }
  function back(event: KeyboardEvent) {
    const key = event.key.toLowerCase(), again = key === "y" || (key === "z" && event.shiftKey);
    if (!(event.ctrlKey || event.metaKey) || (key !== "z" && key !== "y") || typed || !root.checkVisibility()) return;
    const [from, to] = again ? [redo, undo] : [undo, redo], step = from.pop();
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    to.push(kept(step.keys()));
    change(step, null);
  }
  const wrote = () => { typed = true; };

  root.dataset.ink = "text";
  root.addEventListener("pointerdown", down, true);
  root.addEventListener("pointerout", up);
  root.addEventListener("input", wrote);
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
  window.addEventListener("keydown", back, true);
  return () => {
    cancelAnimationFrame(frame);
    writing?.clear();
    canvas.remove();
    delete root.dataset.ink;
    root.removeEventListener("pointerdown", down, true);
    root.removeEventListener("pointerout", up);
    root.removeEventListener("input", wrote);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", up, true);
    window.removeEventListener("keydown", back, true);
  };
}
