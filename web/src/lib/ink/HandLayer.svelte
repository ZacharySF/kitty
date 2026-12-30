<script lang="ts">
  import { setTex } from "../math/tex";
  import { still } from "../motion";
  import DayPeek from "./DayPeek.svelte";
  import { parsed, printed, spoken } from "./formula";
  import type { Hand, Shown } from "./hand.svelte";
  import { marksOf } from "./lines";
  import { markOf } from "./marks";
  import type { Unsure } from "./read";
  import type { View } from "./wet";

  /** What stands over the page for what was read: a print while he points at it, a dotted line under a sign it can't tell, the day a date went to. */
  let { hand, view, height, quiet }: {
    hand: Hand;
    view: View;
    height: number;
    /** Something else is shown over the page. */
    quiet: boolean;
  } = $props();
  const MOST = 64;
  /** As high as half of the writing, and no wider than it. */
  function fits(node: HTMLElement, wide: number) {
    const set = node.firstElementChild as HTMLElement | null, own = set?.getBoundingClientRect().width ?? 0;
    if (set && own > wide) set.style.fontSize = `${wide / own}em`;
  }
  const print = (tex: string) => setTex(printed(parsed(tex).parts));
  const sizeOf = ({ room }: Shown) => Math.min(MOST, (room.b - room.t) * 0.5) * view.zoom;
  const open = $derived(quiet ? [] : hand.shown.flatMap((shown) => shown.line.unsure.map((doubt) => {
    const { l, r, b } = markOf(marksOf(shown.strokes.filter((e) => doubt.strokes.includes(e.id))).flatMap((mark) => mark.line));
    return { shown, doubt, l: l * view.zoom + view.x, r: r * view.zoom + view.x, b: b * view.zoom + view.y };
  })));
  let choices = $state<HTMLElement>();
  function ask(doubt: Unsure) {
    hand.asked = hand.asked === doubt ? null : doubt;
    if (hand.asked) requestAnimationFrame(() => choices?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true }));
  }
  function keydown(event: KeyboardEvent) {
    if (event.key === "Escape") hand.asked = null;
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") { const all = [...choices!.querySelectorAll("button")]; all[(all.indexOf(event.target as HTMLButtonElement) + 1) % all.length].focus(); }
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
</script>

{#each hand.prints as { of, on } (of.line.strokes.join(" "))}
  {@const size = sizeOf(of)}
  <div class="print" class:on class:still={still()} aria-hidden="true" use:fits={(of.room.r - of.room.l) * view.zoom * 1.06}
    style:left={`${((of.room.l + of.room.r) / 2) * view.zoom + view.x}px`} style:top={`${((of.room.t + of.room.b) / 2) * view.zoom + view.y}px`} style:font-size={`${size}px`}>{@html print(of.line.latex!)}</div>
{/each}
{#each open as { shown, doubt, l, r, b } (doubt.strokes.join(" "))}
  <button type="button" class="unsure" aria-label="Which sign is this?" aria-expanded={hand.asked === doubt} style:left={`${l - 4}px`} style:top={`${b + 9}px`} style:width={`${r - l + 8}px`} onkeydown={(event) => { if (hand.asked === doubt) keydown(event); }} onclick={() => ask(doubt)}></button>
  {#if hand.asked === doubt}
    <div class="choice" role="group" aria-label="Which sign is this?" bind:this={choices} style:left={`${(l + r) / 2}px`} style:top={`${b + 18}px`}>
      {#each doubt.choices as choice (choice)}<button type="button" aria-label={spoken(parsed(choice).parts)} onkeydown={keydown} onclick={() => void hand.choose(shown, doubt, choice)}>{@html print(choice)}</button>{/each}
    </div>
  {/if}
{/each}
<DayPeek peek={hand.peek} {height} />

<style>
  .print { position: absolute; z-index: 2; translate: -50% -50%; color: var(--read); line-height: 1; white-space: nowrap; opacity: 0; transition: opacity 160ms ease-out; pointer-events: none; }
  .print.on { opacity: 1; }
  @starting-style { .print.on { opacity: 0; } }
  .print.still { transition: none; }
  .print :global(.katex), .choice :global(.katex) { font-size: 1em; }
  .unsure { position: absolute; z-index: 2; height: 16px; padding: 0; border: 0; border-top: 3px dotted var(--read); border-radius: 0; background: none; }
  .unsure::before { position: absolute; inset: -12px -6px -4px; content: ""; }
  .choice { position: absolute; z-index: 3; display: flex; gap: 10px; translate: -50% 0; animation: come 160ms ease-out both; }
  .choice button { min-width: 44px; height: 44px; padding: 0 10px; border-radius: 7px; background: none; color: var(--muted); font-size: 26px; line-height: 1; }
  .choice button:is(:hover, :focus-visible) { background: var(--wash); color: var(--read); }
  @keyframes come { from { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .choice { animation: none; } }
  :global(:root[data-motion="reduced"]) .choice { animation: none; }
</style>
