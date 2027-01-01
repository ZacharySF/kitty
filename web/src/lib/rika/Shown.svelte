<script lang="ts">
  import { still } from "../motion";
  import { shown, type Box } from "./shown.svelte";

  /**
   * The dark around what answers (shown.svelte.ts): a veil of the window's own ground over everything, with a hole for each thing
   * that stays lit. Several light up one after the other. Any key or press, and it goes; that press does nothing else.
   */
  const TURN = 250;
  /** It goes more slowly than it is over: the page below takes keys from the first moment. */
  let fades = $state.raw<{ question: string; boxes: Box[] } | null>(null);
  const now = $derived(shown.now);
  let was: typeof shown.now = null;
  $effect(() => {
    const before = was;
    was = now;
    if (now || !before || still()) { fades = null; return; }
    fades = before.dark ? before : { ...before, boxes: [] };
    const gone = setTimeout(() => (fades = null), 300);
    return () => clearTimeout(gone);
  });
  const seen = $derived(now ?? fades);
  const several = $derived((seen?.boxes.length ?? 0) > 1);

  const round = ({ x, y, w, h, r }: Box) => {
    const a = Math.min(r, w / 2, h / 2), arc = (dx: number, dy: number) => `a${a} ${a} 0 0 1 ${dx} ${dy}`;
    return `M${x + a} ${y}h${w - 2 * a}${arc(a, a)}v${h - 2 * a}${arc(-a, a)}h${2 * a - w}${arc(-a, -a)}v${2 * a - h}${arc(a, -a)}z`;
  };
  const around = $derived(`path(evenodd, "M0 0H99999V99999H0z${(seen?.boxes ?? []).map((box) => round(box) + (box.more ?? "")).join("")}")`);

  function take(event: Event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function key(event: KeyboardEvent) {
    // A key that only changes others, as on the way to another window, is not one he goes on with.
    if (!shown.now || ["Shift", "Control", "Alt", "AltGraph", "Meta"].includes(event.key)) return;
    take(event);
    if (!event.repeat && (shown.now.dark || event.key === "Escape")) shown.end(event.key === "Escape");
  }
  function press(event: Event) {
    if (!shown.now) return;
    take(event);
    if (shown.now.dark) shown.end(false);
  }
</script>

<svelte:window onkeydowncapture={key} onpointerdowncapture={press} onwheelcapture={press} />

{#if seen}
  {#each seen.boxes as { x, y, w, day } (day?.date ?? `${x} ${y}`)}{#if day}<b class="day" class:going={!now} class:still={still()} style:left={`${x}px`} style:top={`${y}px`} style:max-width={`${w}px`}><i>{day.date}</i>{day.name}</b>{/if}{/each}
  <div class="veil" class:over={now} class:dark={now?.dark} class:still={still()} data-shown={now?.dark ? "" : undefined} aria-hidden="true">
    <i class="around" style:clip-path={around}></i>
    {#if several && now}{#each seen.boxes as box, turn (turn)}
      {@const delay = `${300 + turn * TURN}ms`}
      {#if box.more}<i class="not-yet around" style:clip-path={`path("${round(box)}${box.more}")`} style:animation-delay={delay}></i>
      {:else}<i class="not-yet" style:left={`${box.x}px`} style:top={`${box.y}px`} style:width={`${box.w}px`} style:height={`${box.h}px`}
        style:border-radius={`${box.r}px`} style:animation-delay={delay}></i>{/if}{/each}{/if}
  </div>
  <p class="asked" class:going={!now} class:still={still()} role="status">{seen.question}</p>
{/if}

<style>
  /* Over the page, her dock and the toasts: while it is there every press is for it. */
  .veil {
    position: fixed;
    inset: 0;
    z-index: 900;
    opacity: 0;
    transition: opacity 300ms;
    pointer-events: none;
  }
  .veil.over {
    pointer-events: auto;
  }
  /* What doesn't answer is seen at 16 %. */
  .veil.dark {
    opacity: 0.84;
  }
  .veil i {
    position: absolute;
    background: var(--solid-void);
  }
  .around {
    inset: 0;
  }
  .dark .not-yet {
    animation: lights 220ms ease-out both;
  }
  @keyframes lights {
    to { opacity: 0; }
  }
  /* Under the veil: it lights up with its day. */
  .day {
    position: fixed;
    z-index: 899;
    overflow: hidden;
    background: var(--solid-void);
    color: var(--ink);
    font: 700 15px / 17px var(--font-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: none;
    transition: opacity 300ms;
  }
  .day i {
    display: inline-block;
    min-width: 26px;
    font-size: 13px;
    font-style: normal;
  }
  .asked {
    position: fixed;
    bottom: 15px;
    left: 20px;
    z-index: 901;
    max-width: calc(100vw - 40px);
    margin: 0;
    padding: 2px 12px;
    overflow: hidden;
    border-radius: var(--r-control);
    background: var(--solid-void);
    color: var(--subtle);
    font: 400 17px / 28px var(--font-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: none;
    transition: opacity 300ms;
  }
  .going {
    opacity: 0;
  }
  .still {
    transition: none;
  }
  .still .not-yet {
    display: none;
  }
</style>
