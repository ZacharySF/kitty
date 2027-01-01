<script lang="ts">
  import { tick, untrack } from "svelte";
  import { longDay } from "../classes/meeting";
  import { wardrobe } from "../themes/wardrobe.svelte";
  import { still } from "../motion";
  import { watchPen } from "../ink/nativePen";
  import { drawn } from "./drawn.svelte";
  import { Leaves } from "./leaves";
  import { shownTitle } from "./place";
  import { along, dayOfPage, HIGH, lineAt, longOf, onPageEdge, parted, WIDE, type DrawnPage } from "./semester";

  /**
   * His pages along the left edge of a drawing page: a thin line for each, in its class's colour, as long as it has ink. The
   * pen at the edge brings them, runs along them, and the page of the line under it stands large at the right. A press opens
   * it; moving away to the right brings back the page he was on. In the middle of the edge the bar's own line stays as it is.
   */
  let { stage, page, active, width, height, onopen, onleave }: {
    stage: HTMLElement | undefined;
    /** The page that is open. */
    page: number;
    /** A drawing page is on screen, and nothing goes on there. */
    active: boolean;
    width: number;
    height: number;
    onopen: (id: number) => Promise<unknown>;
    /** They go; `byKey`: he left them by key. */
    onleave: (byKey: boolean) => void;
  } = $props();
  /** Left of this the pen runs along the lines. */
  const REACH = 300, LEFT = 32, GREY = "#86868b", FADES = 200;
  /** The pen may lift a little higher for so long, in ms, and rests after so long. */
  const LIFTED = 1200, RESTS = 60;
  let out = $state(false), shown = $state(false);
  let root = $state<HTMLElement>(), rows = $state<HTMLCanvasElement>(), large = $state<HTMLCanvasElement>();
  let ratio = $state(1);
  /** The page whose line the pen is at. */
  let on = $state(0);
  const pages = $derived(drawn.here), at = $derived(Math.max(0, pages.findIndex((one) => one.id === on))), now = $derived<DrawnPage | undefined>(pages[at]);
  const place = $derived(along(pages.length, height)), long = $derived(longOf(pages.map((one) => one.ink)));
  const colours = $derived(new Map(wardrobe.dress(drawn.classes).map((one) => [one.id, one])));
  const left = $derived(Math.max(230, 448 - Math.max(0, 1536 - width))), wide = $derived(Math.max(120, Math.min(WIDE, width - left - 48))), high = $derived((wide * HIGH) / WIDE), top = $derived(Math.max(8, (height - high - 35) / 2));
  const name = $derived(now ? (now.subject_id !== null && colours.get(now.subject_id)?.name) || (now.title === "Untitled page" ? "" : shownTitle(now.title)) : ""), day = $derived(now ? longDay(dayOfPage(now)) : "");

  // ── Coming and going ─────────────────────────────────────────────────────
  let leaves: Leaves | undefined, going: ReturnType<typeof setTimeout> | undefined, lifted: ReturnType<typeof setTimeout> | undefined, armed = true, mouse = { y: 0 };
  $effect(() => { if (active) untrack(() => void drawn.load().catch(() => { /* Asked for again when they are brought. */ })); });
  $effect(() => { if (!active) untrack(() => { if (out) { clearTimeout(going); gone(); } }); });
  $effect(() => () => { clearTimeout(going); clearTimeout(lifted); cancelAnimationFrame(frame); leaves?.close(); });
  /** Brings the lines, with the pen at `y`, or by key at the page he is on. */
  function bring(y: number | null) {
    if (!pages.length || out) return;
    clearTimeout(going);
    ratio = window.devicePixelRatio || 1;
    aside = [];
    leaves?.close();
    leaves = new Leaves((one) => drawn.picture(one), (id) => { if (id === on) paint(); });
    on = pages[y === null ? (pages.some((one) => one.id === page) ? pages.findIndex((one) => one.id === page) : pages.length - 1) : lineAt(y, place, pages.length)].id;
    out = true;
    void leaves.unpack(pages, at);
    void drawn.load().catch(() => { /* Those that are there show. */ });
    // The next key is theirs, also when it comes before the next frame.
    void tick().then(() => root?.focus({ preventScroll: true }));
    requestAnimationFrame(() => { shown = out; });
  }
  export function toggle() {
    if (out) return leave(true);
    if (pages.length) bring(null); else void drawn.load().then(() => bring(null), () => { /* There are none to show. */ });
  }
  function leave(byKey = false) {
    if (!out || !shown) return;
    shown = false;
    clearTimeout(lifted);
    onleave(byKey);
    going = setTimeout(gone, still() ? 0 : FADES);
  }
  function gone() {
    out = shown = false;
    leaves?.close();
    leaves = undefined;
  }
  async function open(byKey = false) {
    const { id } = now!;
    if (id !== page) await onopen(id);
    leave(byKey);
  }

  // ── The pen at the edge ──────────────────────────────────────────────────
  function near(event: PointerEvent) {
    if (!active || out || event.pointerType === "touch") return;
    mouse = { y: event.clientY };
    if (!onPageEdge(event.clientX, event.clientY)) { armed = true; return; }
    // A stroke or a drag that ends at the edge was none of this.
    if (event.buttons) armed = false;
    if (!armed || document.querySelector("dialog[open], .side.out, :popover-open")) return;
    bring(event.clientY - stage!.getBoundingClientRect().top);
  }
  /** Flown out of the window over its left side. */
  function flown(event: PointerEvent) { if (event.pointerType !== "touch" && event.clientX <= 0 && !event.buttons) near(new PointerEvent("pointermove", { pointerType: event.pointerType, clientX: 0, clientY: mouse.y })); }
  $effect(() => {
    if (!active || !stage || !pages.length) return;
    const node = stage, whole = document.documentElement;
    node.toggleAttribute("data-page-edge", true);
    window.addEventListener("pointermove", near, true);
    whole.addEventListener("pointerleave", flown);
    return () => {
      node.removeAttribute("data-page-edge");
      window.removeEventListener("pointermove", near, true);
      whole.removeEventListener("pointerleave", flown);
    };
  });
  $effect(() => out ? watchPen((pen) => { clearTimeout(lifted); if (!pen) lifted = setTimeout(() => leave(), LIFTED); }) : undefined);

  // ── Along the lines ──────────────────────────────────────────────────────
  let down: { x: number; y: number } | null = null, turned = 0;
  const spot = (event: MouseEvent) => { const box = root!.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };
  function run(event: PointerEvent) {
    const { x, y } = spot(event);
    if (x < REACH) on = pages[lineAt(y, place, pages.length)].id; else if (!event.buttons) leave();
  }
  function press(event: PointerEvent) { event.preventDefault(); down = spot(event); if (event.pointerType === "touch") run(event); }
  function click(event: MouseEvent) {
    const from = down, to = spot(event);
    down = null;
    // Pulled along them, it was no press.
    if (from && Math.hypot(to.x - from.x, to.y - from.y) < 8 && shown) void open();
  }
  const step = (by: number) => { on = pages[Math.max(place.first, Math.min(pages.length - 1, at + by))].id; };
  function wheel(event: WheelEvent) {
    event.preventDefault();
    const by = (Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX) * (event.deltaMode ? 33 : 1);
    turned = by * turned < 0 ? by : turned + by;
    // One notch of a wheel is one page; a trackpad gives many small ones.
    const steps = Math.abs(by) >= 60 ? Math.sign(by) : Math.trunc(turned / 30);
    if (steps) { step(steps); turned = 0; }
  }
  function key(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 10, PageUp: -10, End: Infinity, Home: -Infinity }[event.key];
    if (by) step(by);
    else if (event.key === "Enter" || event.key === " ") void open(true);
    else if (event.key === "Escape" || event.key.toLowerCase() === "g") leave(true);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  // ── Drawing them ─────────────────────────────────────────────────────────
  let frame = 0, last = 0, resting: ReturnType<typeof setTimeout> | undefined;
  /** How far each line stands aside now. */
  let aside: number[] = [];
  function paint() {
    if (!out || !large || !now) return;
    const pen = large.getContext("2d")!, image = leaves?.of(now.id);
    pen.imageSmoothingQuality = "high";
    if (image) pen.drawImage(image, 0, 0, large.width, large.height); else pen.clearRect(0, 0, large.width, large.height);
  }
  function lines(time: number) {
    frame = 0;
    if (!rows || !out) return;
    const pen = rows.getContext("2d")!, part = still() || !aside.length ? 1 : 1 - Math.exp(-Math.min(50, Math.max(1, time - last)) / 30);
    last = time;
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, rows.width, rows.height);
    let moves = false;
    for (let i = place.first; i < pages.length; i++) {
      const to = parted(i - at), is = (aside[i] ?? 0) + (to - (aside[i] ?? 0)) * part, one = pages[i];
      if (Math.abs(to - is) > 0.1) moves = true;
      aside[i] = is;
      pen.fillStyle = (one.subject_id !== null && colours.get(one.subject_id)?.color) || GREY;
      const y = place.top + (i - place.first) * place.gap + is;
      pen.fillRect(LEFT, i === at ? y - 1 : y, long(one.ink), i === at ? 4 : 2);
    }
    if (moves) frame = requestAnimationFrame(lines);
  }
  $effect(() => {
    void [rows, large, width, height, ratio, colours];
    if (!out || !now) return;
    const one = now;
    untrack(() => {
      paint();
      frame ||= requestAnimationFrame(lines);
      clearTimeout(resting);
      resting = setTimeout(() => void leaves?.sharpen(one), RESTS);
    });
  });
</script>

{#if out}
  <div class="edge" class:shown bind:this={root} role="slider" tabindex="0" aria-label="Pages" aria-orientation="vertical" aria-valuemin={1} aria-valuemax={pages.length} aria-valuenow={at + 1} aria-valuetext={[name, day].filter(Boolean).join(", ")}
    data-kitty-escape onpointermove={run} onpointerdown={press} onclick={click} onwheel={wheel} onkeydown={key} oncontextmenu={(event) => event.preventDefault()}>
    <canvas class="rows" bind:this={rows} width={240 * ratio} height={Math.round(height * ratio)} aria-hidden="true"></canvas>
    <canvas class="large" bind:this={large} width={Math.round(wide * ratio)} height={Math.round(high * ratio)} style:left={`${left}px`} style:top={`${top}px`} style:width={`${wide}px`} style:height={`${high}px`} aria-hidden="true"></canvas>
    <p style:left={`${left}px`} style:top={`${top + high + 15}px`}>{#if name}<span>{name}</span>{/if}<time>{day}</time></p>
  </div>
{/if}

<style>
  .edge { position: absolute; inset: 0; z-index: 6; overflow: hidden; background: var(--solid-void); opacity: 0; transition: opacity 200ms ease; touch-action: none; cursor: default; }
  .edge.shown { opacity: 1; }
  .edge:focus { outline: none; }
  /* The grip at the top of a full screen is of the page that is away. */
  :global([data-kitty-panel]:has(.edge) > .handle) { opacity: 0; }
  canvas { position: absolute; }
  .rows { top: 0; left: 0; width: 240px; height: 100%; }
  p { position: absolute; display: flex; align-items: baseline; gap: 12px; margin: 0; white-space: nowrap; }
  span { color: var(--ink); font-size: 15px; line-height: 21.75px; }
  time { color: var(--subtle); font-size: 13px; line-height: 18px; }
</style>
