<script lang="ts">
  import { still } from "../motion";
  import { watchPen } from "./nativePen";
  import Pad from "./Pad.svelte";
  import { CONTACT } from "./press";
  import { HIGH, WIDE, slip } from "./slip.svelte";

  /**
   * A small sheet in the lower right corner of the window, for a word while something else is open: the corner lifts a little
   * when the pen comes near, pulled up the sheet lies there, and it goes the way it came. Only the pen brings it, and never on
   * the drawing page, which is a sheet itself; over a tool bar that stands at that corner the pen is the bar's. `place`: the
   * name of what is open.
   */
  let { place }: { place: string } = $props();
  const NEAR = 150, PEEK = [30, 26], AWAY = [WIDE + 20, HIGH + 20];
  /** How far the sheet is out, and how far its corner is lifted: 0…1. */
  let out = $state(0), peek = $state(0), near = $state(false), frame = 0;
  let pull: { x: number; y: number; from: number } | null = null;
  const drawing = () => [...document.querySelectorAll(".canvas-stage")].some((stage) => stage.getClientRects().length);
  const tools = (x: number, y: number) => document.elementsFromPoint(x, y).some((one) => one.closest("[role=toolbar]"));

  function glide(ms: number, step: (part: number) => void, end = () => {}) {
    cancelAnimationFrame(frame);
    if (still()) { step(1); end(); return; }
    const from = performance.now(), run = (now: number) => {
      const t = Math.min(1, Math.max(0, now - from) / ms);
      step(t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
      if (t < 1) frame = requestAnimationFrame(run); else end();
    };
    frame = requestAnimationFrame(run);
  }
  async function lift(up: boolean) {
    if (up) { await slip.look(); if (!near || pull || out) return; }
    const from = peek;
    glide(160, (t) => { peek = from + (Number(up) - from) * t; });
  }
  function go(to: 0 | 1) {
    const from = out, lifted = peek;
    if (!to) slip.shut();
    glide(220, (t) => { out = from + (to - from) * t; if (!to) peek = lifted * (1 - t); });
  }
  $effect(() => watchPen((at) => {
    if (pull) return;
    if (out && drawing()) { near = false; go(0); return; }
    const now = !!at && (near || !at.down) && Math.hypot(innerWidth - at.x, innerHeight - at.y) < NEAR && !tools(at.x, at.y) && !drawing();
    if (now === near) return;
    near = now;
    if (!out) void lift(now);
  }));
  $effect(() => () => { cancelAnimationFrame(frame); if (out) slip.shut(); });
  // The calendar's pill stands beside it (calendar/Foot.svelte).
  const lying = $derived(out > 0);
  $effect(() => {
    if (!lying) return;
    document.documentElement.style.setProperty("--slip-w", `${AWAY[0]}px`);
    return () => document.documentElement.style.removeProperty("--slip-w");
  });

  /** The sheet's corner goes with the pen. */
  function hold(event: PointerEvent) {
    if (event.pointerType !== "pen" && !out) return;
    if (event.pointerType === "pen" ? !(event.buttons & CONTACT) : event.button) return;
    event.preventDefault();
    try { (event.currentTarget as Element).setPointerCapture(event.pointerId); } catch { /* The desktop's pen stays with it anyway. */ }
    cancelAnimationFrame(frame);
    if (!out) slip.open(place);
    pull = { x: event.clientX, y: event.clientY, from: out };
  }
  function drag(event: PointerEvent) {
    if (!pull) return;
    out = Math.max(0, Math.min(1, pull.from + ((pull.x - event.clientX) / AWAY[0] + (pull.y - event.clientY) / AWAY[1]) / 2));
  }
  /** Let go on the way it goes back, unless most of it is done. */
  function release() {
    if (!pull) return;
    const { from } = pull;
    pull = null;
    go(from > 0.5 ? (out < 0.7 ? 0 : 1) : out > 0.3 ? 1 : 0);
  }
  /** What lies under it scrolls on. */
  function wheel(event: WheelEvent) {
    const under = document.elementsFromPoint(event.clientX, event.clientY).find((one) => !sheet!.contains(one));
    for (let on: Element | null | undefined = under; on; on = on.parentElement) if (on.scrollHeight > on.clientHeight && /auto|scroll/.test(getComputedStyle(on).overflowY)) { on.scrollBy({ top: event.deltaY, left: event.deltaX }); return; }
  }
  let sheet = $state<HTMLElement>();
</script>

{#snippet grip(away: boolean)}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class:slip-reach={away} class:slip-corner={!away} data-ink onpointerdown={hold} onpointermove={drag} onpointerup={release} onpointercancel={release} onmousedown={(event) => event.preventDefault()} oncontextmenu={(event) => event.preventDefault()}></div>
{/snippet}
{#if near && peek && out < 0.02}{@render grip(true)}{/if}
{#if peek || out}
  <section class="slip" bind:this={sheet} aria-label="Sheet" onwheel={wheel} style:transform={`translate(${AWAY[0] * (1 - out) - PEEK[0] * peek * (1 - out)}px, ${AWAY[1] * (1 - out) - PEEK[1] * peek * (1 - out)}px)`}>
    <Pad bind:doc={slip.doc} label="Sheet" onchange={() => slip.changed()} />
    {@render grip(false)}
  </section>
{/if}

<style>
  .slip { position: fixed; right: 20px; bottom: 20px; z-index: 40; box-sizing: border-box; width: 420px; height: 300px; border: 1px solid var(--hairline); border-radius: 12px; background: var(--solid-void); }
  .slip-reach, .slip-corner { cursor: grab; touch-action: none; }
  .slip-reach { position: fixed; right: 0; bottom: 0; z-index: 39; width: 56px; height: 56px; }
  .slip-corner { position: absolute; top: 0; left: 0; width: 44px; height: 40px; }
</style>
