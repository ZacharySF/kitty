<script module lang="ts">
  /** It ran once since the app was started; from then on it stands at once. */
  let ran = false;
</script>

<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { devicePixelRatio } from "svelte/reactivity/window";
  import { still } from "../motion";
  import { beginDrag } from "../pointerDrag";
  import { shown } from "../rika/shown.svelte";
  import { THEME_EVENT } from "../themes";
  import { wardrobe } from "../themes/wardrobe.svelte";
  import { cardLine, isOpen, nextStep, STAGES, stageLabel, type Card, type Reminder } from "./board";
  import { ease, goneAt, hasPassed, layRiver, mixWays, OUT, spotAt, tripOf, type Memory, type River } from "./river";
  import { mix, RiverPen, type Drawn } from "./riverPen";

  /**
   * What became of every application, as a river of dots: all set off at the left, and you see where each one stops. The
   * first time they run there; later only what changed moves. At rest the dots breathe. A dot is pointed at, pressed,
   * dragged to another stop, or reached with the arrows; for the keyboard and a screen reader each is a button.
   */
  let { cards, reminders, opened, beside, active, onopen, onmove }: {
    cards: Card[];
    reminders: Reminder[];
    /** The one the panel shows. */
    opened: number | null;
    /** So many px at the right belong to the panel. */
    beside: number;
    /** It can be seen: its tab is the open one, and no panel lies over it. */
    active: boolean;
    onopen: (job: number) => void;
    onmove: (card: Card, stage: string) => void;
  } = $props();

  /** One of his dots' cells, in px: whole points of the screen. */
  const cell = $derived(Math.max(1, Math.round(2 * (devicePixelRatio.current ?? 1))) / (devicePixelRatio.current ?? 1));
  /** From its beginning to where all of them stand, after a moment in the field; one that goes on; and room for a panel. In ms. */
  const WAIT = 700, RUN = 4000, ON = 1200, ASIDE = 320;
  /** A picture at rest, in ms: a dot needs longer for a cell, and each costs the window a whole new one. */
  const TICK = 180;
  const WORDS = [["sent", "sent"], ["test", "tests"], ["interview", "interviews"], ["offer", "offers"]];
  /** Of a test, an interview and an offer (design lab); a theme that dresses the classes shows its nearest. */
  const COLOURS = ["#8ab6f9", "#f2d06b", "#87cdb0"];

  let page: HTMLElement;
  let under: HTMLCanvasElement;
  let over: HTMLCanvasElement;
  let width = $state(0), height = $state(0);
  let pen = $state.raw<RiverPen>();
  let memory: Memory | undefined;
  const river = $derived(width > beside && height ? layRiver(cards.map((card) => tripOf(card)), { width: width - beside, height, cell }, memory) : null);
  /** Always in the same order: a button that changes its place among the others loses the keyboard. */
  const buttons = $derived(river ? [...river.places].sort((a, b) => a.id - b.id) : []);
  const byId = $derived(new Map(cards.map((card) => [card.job_id, card])));
  const lines = $derived(new Map(cards.map((card) => [card.job_id, cardLine(card, reminders)])));
  /** An email waits, or something is due soon. */
  const bright = $derived(new Set([...lines].filter(([, line]) => line.soon).map(([id]) => id)));
  /** As the arrows go: who answered, whose next step is nearest first; who has not yet; then who is out. */
  const order = $derived.by(() => {
    const far = (card: Card) => (isOpen(card.status) ? (card.status === "applied" ? 1 : 0) : 2), rank = (card: Card) => STAGES.findIndex((stage) => stage.id === card.status);
    const due = new Map(cards.map((card) => [card, nextStep(card, reminders)]));
    return [...cards].sort((a, b) => far(a) - far(b) || due.get(a)! - due.get(b)! || rank(b) - rank(a) || Date.parse(a.applied_at) - Date.parse(b.applied_at)).map((card) => card.job_id);
  });

  let hovered = $state<number | null>(null), focused = $state<number | null>(null);
  let held = $state.raw<{ id: number; from: number; to: number; x: number; y: number } | null>(null);
  const pointed = $derived(held ? held.id : hovered ?? focused);
  /** Those Rika shows (rika/shown.svelte.ts): they look as if each was pointed at. */
  const told = $derived(active && shown.now ? shown.lit.flatMap((name) => (name.startsWith("job ") ? [Number(name.slice(4))] : [])).filter((id) => byId.has(id)) : []);
  const named = $derived(pointed === null ? told : [pointed]);
  const lit = $derived(new Set(named.length ? named : opened === null ? [] : [opened]));
  /** How many came as far as each stop, while they run too. */
  let counts = $state([0, 0, 0, 0]);
  /** The numbers go aside with the dots. */
  let aside = $state(false);

  // ------------------------------------------------------------------ the picture
  let stands: River | undefined, size = { width: 0, height: 0, beside: 0 };
  let drawn: Drawn[] = [];
  /** They run for the first time; or from where they were on, since `began`. */
  let moves: { opening: true; began: number } | { opening: false; began: number; ms: number; was: Map<number, Drawn> } | null = null;
  let frame = 0, rest: ReturnType<typeof setTimeout> | undefined;
  const opening = () => !!moves?.opening;

  function dye() {
    if (!pen) return;
    const point = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
    const see = (colour: string) => {
      point.fillStyle = colour;
      point.fillRect(0, 0, 1, 1);
      const [r, g, b] = point.getImageData(0, 0, 1, 1).data;
      return [r, g, b] as const;
    };
    const { color, outlineColor, columnRuleColor } = getComputedStyle(under), [ink, soft, ground] = [color, outlineColor, columnRuleColor].map(see);
    const own = COLOURS.map((colour) => see(wardrobe.tint(colour))), light = document.documentElement.dataset.scheme === "light";
    const out = mix(soft, ground, 0.17), dark = own.map(() => mix(ink, ground, 0.25));
    const dots = [ink, ...(light ? dark : own), out];
    pen.inks = {
      dots, quiet: soft, lit: ink, dim: (leg) => (leg ? mix(dots[leg], ground, 0.45) : mix(soft, ground, 0.35)),
      bright: dots.map((colour, leg) => (light || !leg || leg === OUT ? ink : mix(colour, ink, 0.6))),
      courses: [out, ...own.map((colour) => (light ? mix(colour, ink, 0.45) : colour)), out],
    };
  }

  const snapshot = () => new Map(drawn.map((one) => [one.place.id, one]));
  /** Everything as it is at `now`; whether something still moves. */
  function step(now: number): boolean {
    const { places } = stands!;
    if (moves?.opening) {
      const time = Math.max(0, Math.min(1, (now - moves.began - WAIT) / RUN));
      drawn = places.map((place) => ({ place, way: place.way, ...spotAt(place.way, goneAt(place, time)) }));
      count(places.map((place) => goneAt(place, time)));
      if (time === 1) moves = null;
    } else {
      const { was, t } = moves ? { was: moves.was, t: Math.min(1, (now - moves.began) / moves.ms) } : { was: undefined, t: 1 }, by = ease(t);
      const gone: number[] = [];
      drawn = places.map((place) => {
        const end = place.way.s.at(-1)!, old = was?.get(place.id);
        if (!old || t === 1) return gone.push(end), { place, way: place.way, n: place.way.s.length - 1, x: place.x, y: place.y };
        const same = old.way.s.length === place.way.s.length, way = same ? mixWays(old.way, place.way, by) : place.way;
        // It goes on along its new way from where it is beside it.
        const begin = same ? old.way.s.length - 1 : Math.max(0, way.x.filter((x) => x <= old.x).length - 1);
        const spot = spotAt(way, way.s[begin] + (way.s.at(-1)! - way.s[begin]) * by), [fromX, fromY] = same ? [old.way.x.at(-1)!, old.way.y.at(-1)!] : [way.x[begin], way.y[begin]];
        gone.push(way.s[begin] + (way.s.at(-1)! - way.s[begin]) * by);
        return { place, way, n: spot.n, x: spot.x + (old.x - fromX) * (1 - by), y: spot.y + (old.y - fromY) * (1 - by) };
      });
      count(gone);
      if (t === 1) moves = null;
    }
    return !!moves;
  }
  function count(gone: number[]) {
    const next = counts.map((_, stop) => stands!.places.filter((place, n) => hasPassed(place, stop, gone[n])).length);
    if (next.some((value, stop) => value !== counts[stop])) counts = next;
  }
  const breath = () => (still() ? null : performance.now());
  /** Whose course is laid brighter. */
  let laid: ReadonlySet<number> = new Set();
  /** The courses are laid again only while they move, and where another one is to be seen. */
  function paint(courses = !!moves || lit !== laid) {
    if (!pen || !stands) return;
    if (held) drawn = drawn.map((one) => (one.place.id === held!.id ? { ...one, x: held!.x, y: held!.y } : one));
    if (courses) pen.courses(drawn.filter(({ way }) => way.s.length > 1), (laid = lit));
    pen.dots(drawn, stands.dot, { opening: opening(), bright, lit, now: breath() });
    place();
  }
  /** Each name stands over its dot. */
  function place() {
    for (const label of page.querySelectorAll<HTMLElement>(".says")) {
      const one = drawn.find((one) => one.place.id === Number(label.dataset.of));
      if (!one) continue;
      const wide = label.offsetWidth, x = Math.max(16, Math.min(width - beside - wide - 16, one.x - wide / 2)), y = one.y - 38 - stands!.dot * cell * 0.2;
      label.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    }
  }
  // What stays lit of one that Rika shows: its dot, its course and its name. Nothing while it still moves.
  $effect(() => {
    if (!told.length) return;
    shown.spot = (name) => {
      const id = Number(name.slice(4)), one = moves ? undefined : drawn.find((one) => one.place.id === id), label = page.querySelector(`.says[data-of="${id}"]`);
      if (!one || !label || !stands) return null;
      const own = page.getBoundingClientRect(), says = label.getBoundingClientRect(), half = Math.ceil(((stands.dot + 2) / 2) * cell) + 2, { way } = one;
      const [x, y] = [own.left + one.x, own.top + one.y], from = x - half, foot = (at: number) => (at > says.left - 2 && at < says.right + 2 ? says.bottom : -Infinity);
      // Its course ends where its dot begins, and passes under its name: nothing is counted twice.
      const course = [...way.x.keys()].filter((k) => way.s.length > 1 && own.left + way.x[k] < from)
        .map((k) => { const at = own.left + way.x[k], wing = (way.wing[k] + 1) * cell, top = Math.max(own.top + way.y[k] - wing, foot(at)); return [at, top, Math.max(top, own.top + way.y[k] + wing)]; });
      const edge = [...course.map(([at, top]) => `${at} ${top}`), ...course.reverse().map(([at, , low]) => `${at} ${low}`)];
      return { x: from, y: y - half, w: 2 * half, h: 2 * half, more: `M${says.left} ${says.top}H${says.right}V${says.bottom}H${says.left}z${edge.length ? `M${edge.join("L")}z` : ""}` };
    };
  });
  /** Goes on: the next picture of what moves, or the next breath. Nothing while nobody can see it. */
  function go() {
    cancelAnimationFrame(frame);
    clearTimeout(rest);
    if (!stands || !pen) return;
    if (moves && still()) moves = null, step(0), paint(true);
    if (!active) return;
    if (moves) frame = requestAnimationFrame((now) => { step(now); paint(true); go(); });
    else if (!document.hidden && !still()) rest = setTimeout(() => { if (!still()) pen!.breathe(performance.now()); go(); }, TICK);
  }

  // Another river, or the page has another size.
  $effect(() => {
    const next = river;
    if (!next || !pen) return;
    const now = { width, height, beside };
    untrack(() => {
      const before = stands, resized = now.width !== size.width || now.height !== size.height, panel = now.beside !== size.beside;
      pen!.fit(now.width, now.height, cell);
      memory = next.memory;
      stands = next;
      size = now;
      aside = panel && !resized;
      // What is shown has to stand: the first run waits for the next time.
      if (!before) moves = ran || told.length ? null : { opening: true, began: performance.now() };
      else if (moves?.opening) { /* Goes on, wherever they end now. */ }
      else if (resized) moves = null;
      else {
        const was = new Map(before.places.map((place) => [place.id, place]));
        // What was only read again changes nothing, also not for one that is on its way.
        if (next.places.some((place) => { const old = was.get(place.id); return old?.x !== place.x || old.y !== place.y || old.way.s.length !== place.way.s.length; }))
          moves = { opening: false, began: performance.now(), ms: panel ? ASIDE : ON, was: snapshot() };
      }
      ran ||= !told.length;
      step(performance.now());
      paint(true);
      go();
    });
  });
  // Another one is pointed at, or stands out.
  $effect(() => {
    void lit; void held; void bright; void named;
    untrack(() => { if (!moves) paint(); else place(); });
  });
  $effect(() => { void active; untrack(go); });
  onMount(() => {
    pen = new RiverPen(under, over);
    const look = () => { dye(); paint(true); };
    dye();
    window.addEventListener(THEME_EVENT, look);
    document.addEventListener("visibilitychange", go);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(rest);
      window.removeEventListener(THEME_EVENT, look);
      document.removeEventListener("visibilitychange", go);
    };
  });

  // ------------------------------------------------------------------ the hand
  const where = (event: MouseEvent) => { const box = page.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };
  /** The dot at the pointer, not further from it than a hand is steady. */
  function near(event: MouseEvent, reach = 15): number | null {
    if (opening()) return null;
    const { x, y } = where(event);
    let found: number | null = null;
    for (const one of drawn) {
      const far = Math.hypot(one.x - x, one.y - y);
      if (far < reach) [found, reach] = [one.place.id, far];
    }
    return found;
  }
  /** The stop a place on the page belongs to. */
  const stopAt = (x: number) => river!.stops.reduce((best, stop, n) => (Math.abs(stop - x) < Math.abs(river!.stops[best] - x) ? n : best), 0);
  const fingers = (event: PointerEvent) => (event.pointerType === "touch" ? 26 : 15);
  let dragged = false, touched = 15;
  function press(event: PointerEvent) {
    dragged = false;
    touched = fingers(event);
    const id = near(event, touched);
    if (id === null) return;
    const from = stopAt(where(event).x), box = page.getBoundingClientRect();
    const hold = (x: number, y: number) => (held = { id, from, to: stopAt(x - box.left), x: x - box.left, y: y - box.top });
    beginDrag(event, {
      start: (x, y) => { dragged = true; hold(x, y); },
      move: hold,
      drop: () => {
        const { to } = held!, card = byId.get(id);
        letGo();
        if (card && to !== from) onmove(card, STAGES[to].id);
      },
      cancel: letGo,
    });
  }
  /** It runs back, or on to where it was brought. */
  function letGo() {
    held = null;
    moves = { opening: false, began: performance.now(), ms: ASIDE, was: snapshot() };
    go();
  }
  function click(event: MouseEvent) {
    // Space and a screen reader press the button itself.
    if (dragged || !event.detail) return;
    const id = near(event, touched);
    if (id !== null) onopen(id);
  }

  // ------------------------------------------------------------------ the keys
  export const goesRight = () => cards.length > 0;
  export async function focus(job: number) {
    await tick();
    page?.querySelector<HTMLElement>(`[data-job="${job}"]`)?.focus({ preventScroll: true });
  }
  export function handleKey(event: KeyboardEvent): boolean {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key], card = focused === null ? undefined : byId.get(focused);
    if (event.key === "Escape" && card) (document.activeElement as HTMLElement).blur();
    else if (event.key === "Enter" && card) onopen(card.job_id);
    else if (!by) return false;
    else if (!event.shiftKey) {
      const n = card ? order.indexOf(card.job_id) + by : 0;
      hovered = null;
      void focus(order[(n + order.length) % order.length]);
    } else {
      const next = STAGES[STAGES.findIndex((stage) => stage.id === card?.status) + by];
      if (card && isOpen(card.status) && next && !event.key.endsWith("p") && !event.key.endsWith("n")) onmove(card, next.id);
    }
    return true;
  }
</script>

<!-- The dots are canvas: what presses them is found by where they are, for the keyboard by the buttons over them. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<section class="river" class:narrow={width - beside < 620} class:holding={held} class:on={hovered !== null} aria-label="Applications" inert={!active} bind:this={page} bind:clientWidth={width} bind:clientHeight={height}
  onpointermove={(event) => { if (!held && event.pointerType !== "touch") hovered = near(event); }} onpointerleave={() => (hovered = null)} onpointerdown={press} onclick={click}>
  <canvas bind:this={under} aria-hidden="true"></canvas>
  <canvas bind:this={over} aria-hidden="true"></canvas>
  {#if river}
    {#each WORDS as [one, many], stop (many)}
      {@const all = river.places.filter((place) => place.reached >= stop).length}
      {#if all || held}<p class:aside class:none={!counts[stop]} class:to={held && held.to === stop && held.from !== stop} style:translate={`${stop ? river.stops[stop] - 8 : river.stops[0] * 0.545}px`}
          >{#if all}{counts[stop]}{/if}<small>{all === 1 ? one : many}</small></p>{/if}
    {/each}
    {#each buttons as { id, x, y } (id)}
      {@const card = byId.get(id)}
      {#if card}<button type="button" data-pipeline data-own-caret data-job={id} aria-label={`${card.company_name}, ${stageLabel(card.status)}`} aria-current={opened === id ? "true" : undefined}
          tabindex={id === (focused ?? order[0]) ? 0 : -1} style:translate={`${x - 12}px ${y - 12}px`} onfocus={() => (focused = id)} onblur={() => (focused = null)}
          onclick={(event) => { if (!event.detail) onopen(id); }}></button>{/if}
    {/each}
  {/if}
  {#each named as id (id)}{@const card = byId.get(id)}{#if card}<span class="says" data-of={id}>{card.company_name}<small>{lines.get(id)!.text}</small></span>{/if}{/each}
</section>

<style>
  .river {
    position: relative;
    min-width: 0;
    overflow: hidden;
    user-select: none;
    touch-action: none;
  }
  .on {
    cursor: pointer;
  }
  .holding {
    cursor: grabbing;
  }
  .river > * {
    position: absolute;
    top: 0;
    left: 0;
  }
  /* Its three colours are read from here: the ink, the soft grey and the ground. */
  canvas {
    color: var(--ink);
    outline: 0 solid var(--muted);
    column-rule: 0 solid var(--solid-void);
    image-rendering: pixelated;
    pointer-events: none;
  }
  p {
    margin: 2px 0 0;
    color: var(--ink);
    font: 400 44px / 48px var(--font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    pointer-events: none;
    transition: opacity 0.3s;
  }
  p.aside {
    transition: opacity 0.3s, translate 0.32s cubic-bezier(0.65, 0, 0.35, 1);
  }
  p small {
    margin-left: 10px;
    color: var(--muted);
    font-size: 20px;
  }
  .none {
    opacity: 0;
  }
  /* Where a dot is held, all four stops are named, and the one it would go to stands out. */
  .holding p {
    opacity: 0.45;
  }
  .holding .to {
    opacity: 1;
  }
  button {
    width: 24px;
    height: 24px;
    padding: 0;
    background: none;
    pointer-events: none;
  }
  /* The dot itself says it: larger, white, with its name over it. */
  button:focus-visible {
    outline: none;
  }
  .says {
    z-index: 1;
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--solid-void);
    font-size: 15px;
    line-height: 20px;
    white-space: nowrap;
    pointer-events: none;
  }
  .says small {
    margin-left: 10px;
    color: var(--muted);
    font-size: 15px;
  }
  /* A phone, or what a panel leaves of a small window: the word stands under its number. */
  .narrow p {
    font-size: 26px;
    line-height: 28px;
  }
  .narrow p small {
    display: block;
    margin: 0;
    font-size: 13px;
    line-height: 16px;
  }
</style>
