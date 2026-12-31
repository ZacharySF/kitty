<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { FILM, filmOf, sceneAt } from "../ink/replay";
  import { onPixels, Scene } from "../ink/scene";
  import { Replaying, type Host } from "../ink/shows.svelte";
  import { SlideShow } from "../ink/slides";
  import type { View } from "../ink/wet";
  import { perFrame } from "../pace";
  import { bounds, emptyDocument, lightPaper, markBox, pagePainter, strokeColor, type Bounds, type CanvasElement, type PageItem } from "../notesCanvas";
  import type { ExamPage } from "./pages";

  /** The pages write themselves again, all of them in four minutes. A press stops and goes on; the thin line at the foot is pulled to any moment. */
  let { pages, w, h, ink, paper }: { pages: ExamPage[]; w: number; h: number; ink: string; paper: string } = $props();
  const film = untrack(() => filmOf(pages.map((page) => page.elements)));
  /** Room left beside and over a page; a page that would be smaller than this is followed along instead. */
  const ASIDE = 32, OVER = 25, LEAST = 0.45;
  /** How long the hand's way over a long page takes, in ms. */
  const FOLLOWS = 320;
  const NONE = new Map<string, HTMLImageElement>();

  /** One of the two sheets: while one shows its page the other fades with the one before. */
  class Leaf {
    page = -1;
    view: View = { x: 0, y: 0, zoom: 1 };
    #play: Replaying | null = null;
    #scene: Scene<PageItem>;
    #slides: SlideShow;
    #doc = emptyDocument();
    #room: Bounds = { x: 0, y: 0, w: 1, h: 1 };
    #turn = 0;
    #again: CanvasElement[] | undefined;
    #at: CanvasElement | null = null;
    readonly canvas: HTMLCanvasElement;
    readonly over: HTMLCanvasElement;
    constructor(canvas: HTMLCanvasElement, over: HTMLCanvasElement) {
      this.canvas = canvas;
      this.over = over;
      this.#scene = new Scene(canvas, request);
      this.#slides = new SlideShow(request, () => {});
    }
    show(page: number) {
      const { elements, slides } = pages[page];
      this.page = page;
      this.#doc = { ...emptyDocument(), elements };
      this.#slides.take(slides, !lightPaper(paper));
      const host: Host = { over: () => this.over, colour: (e) => strokeColor(e, paper), paper: () => paper, follow: (e) => (this.#at = e),
        again: (what) => { if (what === "all") this.#turn++; else if (what) this.#again = [...(this.#again ?? []), ...what]; } };
      this.#play = new Replaying(elements, host, () => {});
      this.#at = this.#play.plan.steps[0].e;
      this.#room = bounds([...elements.map(markBox), ...slides])!;
      this.#turn++;
      this.look(1);
    }
    /** Where the page stands: whole and in the middle, or where the hand is; `part` of the way there. */
    look(part: number) {
      const { x, y, w: wide, h: high } = this.#room, [across, down] = [w - 2 * ASIDE, h - 2 * OVER], whole = Math.min(1, across / wide, down / high), zoom = Math.max(whole, Math.min(1, LEAST));
      const e = this.#at!, was = this.view;
      /** The middle of a side that has room, else so that the stroke is well in sight and nothing but the page shows. */
      const along = (from: number, long: number, room: number, edge: number, at: number, size: number, now: number) => {
        if (long * zoom <= room) return edge + (room - long * zoom) / 2 - from * zoom;
        const [low, top] = [edge + room - (from + long) * zoom, edge - from * zoom], [first, last] = [edge + room * 0.12 - at * zoom, edge + room * 0.72 - (at + size) * zoom];
        return Math.min(top, Math.max(low, now < first ? first : now > last ? last : now));
      };
      const to = { x: along(x, wide, across, ASIDE, e.x, e.w, was.x), y: along(y, high, down, OVER, e.y, e.h, was.y) };
      this.view = { x: was.x + (to.x - was.x) * part, y: was.y + (to.y - was.y) * part, zoom };
    }
    to(now: number, part: number) {
      this.#play!.to(now);
      this.look(part);
    }
    paint() {
      if (this.page < 0) return;
      const ratio = window.devicePixelRatio || 1, view = onPixels(this.view, ratio);
      this.#slides.look(view, w, h, ratio);
      this.#scene.paint(pagePainter(this.#doc, NONE, ink, paper, 0, { slides: this.#slides.shown, shade: this.#play!.shade, turn: this.#turn, again: this.#again }), view, w, h, ratio);
      this.#again = undefined;
      const { canvas, over } = this;
      if (over.width !== canvas.width || over.height !== canvas.height) { over.width = canvas.width; over.height = canvas.height; }
      this.#play!.paint(view, ratio);
    }
    stop() { this.#scene.stop(); this.#slides.stop(); }
  }
  let sheets = $state<HTMLElement[]>([]), leaves: Leaf[] = [], front = $state(0), node = $state<HTMLElement>();
  let time = $state(0), playing = $state(true), frame = 0, before = 0;
  function request() { frame ||= requestAnimationFrame(step); }
  function show(part: number) {
    const { page, now } = sceneAt(film, time);
    if (leaves[front].page !== page) { front = 1 - front; if (leaves[front].page !== page) leaves[front].show(page); }
    leaves[front].to(now, part);
    leaves[front].paint();
  }
  function step(at: number) {
    frame = 0;
    const passed = Math.min(100, at - before);
    before = at;
    if (playing) { time = Math.min(FILM, time + passed); if (time >= FILM) playing = false; }
    show(playing ? 1 - Math.exp(-passed / FOLLOWS) : 1);
    if (playing) request();
  }
  function play(on: boolean) {
    if (on && time >= FILM) time = 0;
    playing = on;
    before = performance.now();
    request();
  }
  onMount(() => {
    leaves = sheets.map((sheet) => { const [canvas, over] = sheet.querySelectorAll("canvas"); return new Leaf(canvas, over); });
    play(true);
    return () => { cancelAnimationFrame(frame); for (const leaf of leaves) leaf.stop(); };
  });
  $effect(() => { void [w, h, ink, paper]; untrack(() => { for (const leaf of leaves) if (leaf.page >= 0) leaf.look(1); if (leaves.length) request(); }); });

  // ── The line at the foot ─────────────────────────────────────────────────
  /** What it did before the line was taken in the hand. */
  let held: boolean | null = null;
  function seek(to: number) { time = Math.max(0, Math.min(FILM, to)); request(); }
  const pull = perFrame((x: number) => { const box = node!.getBoundingClientRect(); seek(((x - box.left) / box.width) * FILM); });
  function press(event: PointerEvent) {
    if (event.button) return;
    event.preventDefault();
    event.stopPropagation();
    try { node!.setPointerCapture(event.pointerId); } catch { /* Moves outside of it are missed. */ }
    held = playing;
    playing = false;
    pull(event.clientX);
  }
  function lift() {
    if (held === null) return;
    pull.flush();
    const was = held;
    held = null;
    if (was && time < FILM) play(true);
  }
  function key(event: KeyboardEvent) {
    const by = { ArrowRight: 5000, ArrowUp: 5000, ArrowLeft: -5000, ArrowDown: -5000 }[event.key];
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (by) seek(time + by);
    else if (event.key === " ") play(!playing);
    else if (event.key === "Home") seek(0);
    else if (event.key === "End") seek(FILM);
    else return;
    event.preventDefault();
  }
  const clock = $derived(`${Math.floor(time / 60_000)}:${String(Math.floor(time / 1000) % 60).padStart(2, "0")}`);
</script>

<svelte:window onkeydown={key} />

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (Space does it, too) -->
<div class="film" onclick={() => play(!playing)}>
  {#each [0, 1] as i (i)}<div class="leaf" class:on={front === i} bind:this={sheets[i]} aria-hidden="true"><canvas></canvas><canvas></canvas></div>{/each}
</div>
<div class="far" role="slider" tabindex="0" aria-label="Time" aria-valuemin={0} aria-valuemax={FILM / 1000} aria-valuenow={Math.round(time / 1000)} aria-valuetext={`${clock}, ${playing ? "playing" : "paused"}`} bind:this={node}
  onpointerdown={press} onpointermove={(event) => { if (held !== null) pull(event.clientX); }} onpointerup={lift} onpointercancel={lift}><i style:width={`${(time / FILM) * 100}%`}></i></div>

<style>
  .film, .leaf { position: absolute; inset: 0; }
  .leaf { opacity: 0; transition: opacity 700ms ease; }
  .leaf.on { opacity: 1; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .far { position: absolute; right: 32px; bottom: 21px; left: 32px; height: 2px; background: #2c2c2e; touch-action: none; }
  .far i { display: block; height: 2px; background: #86868b; }
  .far::before { content: ""; position: absolute; inset: -20px 0; cursor: ew-resize; }
  .far:focus-visible { outline: 1px solid #86868b; outline-offset: 6px; }
  @media (prefers-reduced-motion: reduce) { .leaf { transition: none; } }
  :global(:root[data-motion="reduced"]) .leaf { transition: none; }
</style>
