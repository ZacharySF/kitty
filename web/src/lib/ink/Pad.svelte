<script lang="ts" module>
  /** What the pen is on every small sheet, until the app closes. An empty colour is the ink of the theme. */
  const hand = $state<{ tool: string; color: string }>({ tool: "pen", color: "" });
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import { still } from "../motion";
  import { bounds, inkColor, insidePolygon, lassoSelection, pagePainter, removeElements, strokeColor, wetBlend, type CanvasDocument, type CanvasElement, type PageItem, type Point } from "../notesCanvas";
  import { Buttons, type Hands } from "./buttons.svelte";
  import { chosen, type Sized } from "./chosen.svelte";
  import { SETTLES } from "./fresh";
  import { INKS } from "./inks";
  import { otherPen, type Pen } from "./otherPen";
  import PenButtons from "./PenButtons.svelte";
  import { PenNear, pressOf, pressureOf, samplesOf } from "./press";
  import { Pull } from "./pull";
  import { PLAIN } from "./ring";
  import { Scene } from "./scene";
  import { straightened } from "./shapes";
  import type { Host } from "./shows.svelte";
  import { Unwriting } from "./unwrite";
  import { Writing } from "./writing";
  import { erased, inkOf, struckBy } from "./written";

  /**
   * A small sheet to write on, as large as what it stands in, with the pens and both buttons of the pen and nothing else on
   * it. Whoever shows it holds the page (`doc`) and hears of every change. The keyboard stays where it was; only Ctrl + Z
   * right after the pen takes back the last step here.
   */
  let { doc = $bindable(), label, onchange, ontap }: {
    doc: CanvasDocument;
    label: string;
    onchange?: () => void;
    /** A tap on the empty sheet: true where it was not meant as a dot. */
    ontap?: () => boolean;
  } = $props();
  const AT = { x: 0, y: 0, zoom: 1 }, NONE = new Map<string, HTMLImageElement>();
  let root = $state<HTMLElement>(), canvas = $state<HTMLCanvasElement>(), wetCanvas = $state<HTMLCanvasElement>();
  let width = $state(0), height = $state(0), theme = $state.raw({ ink: "", paper: "" });
  const color = $derived(hand.color || theme.ink);
  const sized = $derived<Sized>(hand.tool === "highlighter" || hand.tool === "eraser" ? hand.tool : chosen.nib);
  const near = new PenNear(), layer = () => doc.layers[0].id;
  let hover = $state.raw<{ at: readonly number[]; eraser: boolean } | null>(null);

  // ── Drawing it ───────────────────────────────────────────────────────────
  let live: Writing | null = null, drying: Writing | null = null, pull: Pull<CanvasElement> | null = null, scene: Scene<PageItem> | undefined;
  let frame = 0, stale = true, turn = 0, again: CanvasElement[] | undefined;
  const born = new Map<string, number>();
  const ageOf = (e: CanvasElement) => { const at = born.get(e.id); return at === undefined ? 1 : Math.min(1, (performance.now() - at) / SETTLES); };
  function repaint(what: readonly CanvasElement[] | "all") {
    if (what === "all") turn++; else again = [...(again ?? []), ...what];
    request();
  }
  function request(page = true) { stale ||= page; frame ||= requestAnimationFrame(paint); }
  function paint() {
    frame = 0;
    if (!canvas || !wetCanvas || !width) return;
    const ratio = window.devicePixelRatio || 1;
    if (pull?.done) endPull();
    if (stale) {
      stale = false;
      scene ??= new Scene(canvas, request);
      scene.paint(pagePainter(doc, NONE, theme.ink, theme.paper, 0, { shade: (e) => (e === pull?.element ? 0 : (back?.shade(e) ?? 1)), turn, age: ageOf, again }), AT, width, height, ratio);
      again = undefined;
      if (wetCanvas.width !== canvas.width || wetCanvas.height !== canvas.height) { wetCanvas.width = canvas.width; wetCanvas.height = canvas.height; }
    }
    if (drying) { drying.clear(); drying = null; }
    back?.paint(AT, ratio);
    live?.paint(AT, ratio);
    if (pull) { pull.paint(AT, ratio); request(false); }
  }
  function endPull() {
    if (!pull) return;
    const { element } = pull;
    pull.clear();
    pull = null;
    repaint([element]);
  }
  $effect(() => { void [doc, theme, width, height]; request(); });

  // ── Its steps back ───────────────────────────────────────────────────────
  let steps: CanvasDocument[] = [], mine = false;
  function settle(before: CanvasDocument) {
    if (doc === before) return;
    steps = [...steps.slice(-99), before];
    onchange?.();
  }
  function keydown(event: KeyboardEvent) {
    if (["Control", "Shift", "Meta", "Alt"].includes(event.key)) return;
    if (mine && steps.length && (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
      event.preventDefault();
      event.stopPropagation();
      doc = steps[steps.length - 1];
      steps = steps.slice(0, -1);
      picked = [];
      onchange?.();
    } else mine = false;
  }
  function elsewhere(event: PointerEvent) { if (!root?.contains(event.target as Node)) { mine = false; picked = []; } }

  // ── The pen ──────────────────────────────────────────────────────────────
  type Gesture = { mode: "draw" | "erase" | "loop" | "move"; before: CanvasDocument; last: Point };
  let gesture: Gesture | null = null, freed: Point | null = null;
  let picked = $state.raw<string[]>([]), loop = $state.raw<Point[]>([]);
  const around = $derived(bounds(doc.elements.filter((e) => picked.includes(e.id))));
  function at(event: PointerEvent): Point {
    const box = canvas!.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top, pressureOf(event)];
  }
  function capture(pointer: number) { try { canvas!.setPointerCapture(pointer); } catch { /* Moves outside of it are missed. */ } }
  function startInk(event: PointerEvent) {
    endPull();
    freed = null;
    if (!own) otherPen.wrote();
    const box = canvas!.getBoundingClientRect(), nib = hand.tool === "highlighter" ? "band" : chosen.nib, [x, y] = at(event);
    wetCanvas!.style.mixBlendMode = nib === "band" ? wetBlend(doc, [], x, y, theme.paper) : "";
    live = new Writing(wetCanvas!, { nib, width: chosen.size(sized), color: strokeColor({ kind: nib === "band" ? "highlighter" : "pen", color, nib }, theme.paper, 0) }, 1, event,
      (sample) => [sample.clientX - box.left, sample.clientY - box.top], () => request(false));
  }
  function dryInk(event?: PointerEvent) {
    const wet = live!, { nib } = wet.stroke, { samples, scribbled, tap } = wet.end(event);
    drying = wet;
    live = null;
    request(false);
    if (tap && (picked.length || (!doc.elements.length && ontap?.()))) { picked = []; return; }
    picked = [];
    const struck = scribbled ? struckBy(doc, wet, samples) : null;
    if (struck?.size) { doc = removeElements(doc, struck); return; }
    const line = nib === "band" && !wet.cleaned ? straightened(samples, 1) : null, e = inkOf(wet, line ?? samples, layer(), color);
    doc = { ...doc, elements: [...doc.elements, e] };
    if (line && !still()) pull = new Pull(wetCanvas!, e, wet.stroke, 1, wet.start, samples, line);
    if (INKS[nib].settles) born.set(e.id, performance.now());
  }
  const erase = (p: Point) => { doc = erased(doc, p, chosen.size("eraser"), chosen.eraser === "precise", (e, left) => { if (born.has(e.id)) for (const piece of left) born.set(piece.id, born.get(e.id)!); }); };
  let own: { tool: string; nib: Pen["nib"]; color: string } | null = null, back: Unwriting | null = null;
  const host: Host = { over: () => wetCanvas!, paper: () => theme.paper, colour: (e) => strokeColor(e, theme.paper), again: (what) => { if (what) repaint(what); else request(false); }, follow: () => {} };
  const hands: Hands = {
    at, capture,
    down(event) {
      hover = freed = null;
      const press = event.pointerType === "pen" ? buttons.press : pressOf(event, near.near);
      // There is no page to move here.
      if (press === "ignore" || press === "pan" || gesture || (event.pointerType !== "pen" && event.button)) return;
      event.preventDefault();
      capture(event.pointerId);
      mine = true;
      const p = at(event), mode = press === "erase" || hand.tool === "eraser" ? "erase" : around && insidePolygon(p, [[around.x - 6, around.y - 6, 1], [around.x + around.w + 6, around.y - 6, 1], [around.x + around.w + 6, around.y + around.h + 6, 1], [around.x - 6, around.y + around.h + 6, 1]]) ? "move" : hand.tool === "lasso" ? "loop" : "draw";
      gesture = { mode, before: doc, last: p };
      if (mode === "draw") startInk(event);
      else if (mode === "erase") erase(p);
      else if (mode === "loop") { picked = []; loop = [p]; }
    },
    move(event) {
      const p = at(event);
      if (!gesture) {
        const eraser = hand.tool === "eraser";
        hover = event.pointerType === "pen" && (eraser || hand.tool === "pen" || hand.tool === "highlighter") ? { at: p, eraser } : null;
        return;
      }
      event.preventDefault();
      const { mode, last, before } = gesture;
      if (mode === "draw") {
        if (freed && Math.hypot(p[0] - freed[0], p[1] - freed[1]) > 6) startInk(event);
        live?.move(event);
        if (live?.full) { dryInk(); startInk(event); }
      } else if (mode === "loop") loop = [...loop, ...samplesOf(event).map(at)];
      else if (mode === "move") {
        const by = [p[0] - last[0], p[1] - last[1]];
        doc = { ...doc, elements: before.elements.map((e) => (picked.includes(e.id) ? { ...e, x: e.x + by[0], y: e.y + by[1] } : e)) };
      } else {
        const far = Math.min(100, Math.max(1, Math.ceil(Math.hypot(p[0] - last[0], p[1] - last[1]) / chosen.size("eraser"))));
        for (let i = 1; i <= far; i++) erase([last[0] + ((p[0] - last[0]) * i) / far, last[1] + ((p[1] - last[1]) * i) / far, 1]);
        hover = { at: p, eraser: true };
        gesture.last = p;
      }
    },
    up(event) { finish(event); },
    quiet() { hover = null; },
    take(what) {
      if ("nib" in what) { chosen.nib = what.nib; hand.tool = "pen"; }
      else if ("tool" in what) hand.tool = what.tool;
      else if (picked.length) { const before = doc; doc = { ...doc, elements: doc.elements.map((e) => (picked.includes(e.id) ? { ...e, color: what.colour } : e)) }; settle(before); }
      else { hand.color = what.colour; if (hand.tool !== "highlighter") hand.tool = "pen"; }
      if (!("colour" in what)) picked = [];
    },
    // Nobody answers here: that is for the pages in Notes.
    ask() {},
    other(on) {
      if (on) own = { tool: hand.tool, nib: chosen.nib, color: hand.color };
      const next = on ? otherPen.of(hand.tool) : own!;
      hand.tool = next.tool; chosen.nib = next.nib; hand.color = next.color;
      if (!on) own = null;
    },
    rule(on, event) {
      if (!live) return;
      if (on) return live.rule(event);
      dryInk();
      freed = at(event);
    },
    back(px) {
      if (!back) {
        if (px < 2 || gesture) return;
        const next = new Unwriting(doc.elements, host);
        if (next.empty) return;
        endPull();
        picked = [];
        wetCanvas!.style.mixBlendMode = "";
        back = next;
      }
      back.pull(px);
    },
    rest() {
      if (!back) return;
      const before = doc, { taken } = back;
      back = null;
      const over = wetCanvas!.getContext("2d")!;
      over.setTransform(1, 0, 0, 1, 0, 0);
      over.clearRect(0, 0, wetCanvas!.width, wetCanvas!.height);
      repaint("all");
      if (!taken.size) return;
      mine = true;
      doc = removeElements(doc, taken);
      settle(before);
    },
  };
  function finish(event?: PointerEvent) {
    if (!gesture) return;
    const { mode, before } = gesture;
    gesture = null;
    if (mode === "draw" && live) dryInk(event);
    else if (mode === "loop") { picked = lassoSelection(doc, loop); loop = []; }
    hover = null;
    settle(before);
  }
  const buttons = new Buttons(hands);
  function hear(event: PointerEvent) { near.note(event); buttons.hear(event); }
  function gone(event: PointerEvent) {
    near.note(event);
    // What a pen wrote until it was pulled away stays.
    if (event.type === "pointercancel") finish();
    if (event.pointerType === "pen") buttons.gone();
    hover = null;
  }
  $effect(() => { const { tool } = hand, now = { tool, nib: chosen.nib, color }; if (color && !own && (tool === "pen" || tool === "highlighter")) otherPen.holds(now as Pen); });

  onMount(() => {
    const look = () => { const style = getComputedStyle(document.documentElement); theme = { ink: style.getPropertyValue("--ink").trim(), paper: style.getPropertyValue("--solid-void").trim() }; };
    look();
    const settling = setInterval(() => {
      if (!born.size || live) return;
      repaint(doc.elements.filter((e) => born.has(e.id)));
      for (const [id, at] of born) if (performance.now() - at >= SETTLES) born.delete(id);
    }, 1000);
    window.addEventListener("kitty:theme", look);
    window.addEventListener("keydown", keydown, true);
    window.addEventListener("pointerdown", elsewhere, true);
    return () => {
      finish();
      buttons.gone();
      clearInterval(settling);
      cancelAnimationFrame(frame);
      scene?.stop();
      window.removeEventListener("kitty:theme", look);
      window.removeEventListener("keydown", keydown, true);
      window.removeEventListener("pointerdown", elsewhere, true);
    };
  });
</script>

<div class="pad" class:hovering={hover} bind:this={root} bind:clientWidth={width} bind:clientHeight={height}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <canvas bind:this={canvas} data-ink aria-label={label} onpointerdown={hear} onpointermove={hear} onpointerup={hear} onpointercancel={gone} onpointerleave={gone}
    onmousedown={(event) => event.preventDefault()} oncontextmenu={(event) => event.preventDefault()}></canvas>
  <canvas class="wet" bind:this={wetCanvas} aria-hidden="true"></canvas>
  {#if around || loop.length}<svg aria-hidden="true">
      {#if around}<rect x={around.x - 4} y={around.y - 4} width={around.w + 8} height={around.h + 8} />{/if}
      {#if loop.length}<polyline points={loop.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} />{/if}
    </svg>{/if}
  {#if hover}{@const size = Math.max(3, hover.eraser ? chosen.size("eraser") * 2 : chosen.size(sized))}<i class="nib" class:eraser={hover.eraser} aria-hidden="true" style:transform={`translate(${hover.at[0]}px, ${hover.at[1]}px)`} style:width={`${size}px`} style:height={`${size}px`} style:--nib={inkColor({ kind: hand.tool, color }, theme.paper)}></i>{/if}
  <PenButtons {buttons} tool={hand.tool} color={hand.color || PLAIN} paper={theme.paper} />
</div>

<style>
  .pad { position: absolute; inset: 0; isolation: isolate; border-radius: inherit; }
  canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; border-radius: inherit; touch-action: none; cursor: crosshair; }
  .hovering canvas { cursor: none; }
  .wet, svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  svg { fill: none; stroke: var(--accent); stroke-width: 1.5; }
  polyline { stroke-dasharray: 5 4; }
  .nib { position: absolute; top: 0; left: 0; translate: -50% -50%; border-radius: 50%; background: var(--nib); pointer-events: none; }
  .nib.eraser { border: 1px solid color-mix(in srgb, var(--ink) 75%, transparent); background: none; }
</style>
