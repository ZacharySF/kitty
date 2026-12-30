<script lang="ts">
  import { untrack } from "svelte";
  import { setTex, mathInline } from "../math/tex";
  import { GRAPH, type Asking } from "./asking.svelte";
  import AskGraph from "./AskGraph.svelte";
  import AskHand from "./AskHand.svelte";
  import { parsed, printed } from "./formula";
  import type { XY } from "./shapes";
  import type { View } from "./wet";

  /** What stands over the page while he asks about a spot: his loop, a slow dot, and then what Rika says, right beside it. */
  let { asking, view, height, light }: { asking: Asking; view: View; height: number; /** On light paper. */ light: boolean } = $props();
  const question = $derived(asking.now), place = $derived(question?.place), answer = $derived(question?.answer), graph = $derived(question?.graph);
  /** A smooth line through the loop's points. */
  const path = (line: readonly XY[]) => line.map(([x, y], i) => { const next = line[i + 1]; return !i ? `M${x} ${y}` : next ? `Q${x} ${y} ${(x + next[0]) / 2} ${(y + next[1]) / 2}` : `L${x} ${y}`; }).join("");
  const LINE = 21, UNDER = 14, MOST = 440, RESULT = 38;
  // What is read of the page, or a sign he settles, may make a function of it.
  $effect(() => { if (question) asking.look(); });
  $effect(() => { if (graph) untrack(() => asking.settle(GRAPH, true)); });
  let said = $state<HTMLElement>();
  /** Two lines at most: a longer one is broader. */
  $effect(() => {
    if (!said || !answer) return;
    const words = said.querySelector<HTMLElement>("p"), result = said.querySelector<HTMLElement>(".result");
    if (words) for (let wide = 270; words.offsetHeight > 2 * LINE + 8 && wide < MOST; wide += 34) said.style.width = `${wide + 34}px`;
    const own = result?.firstElementChild?.getBoundingClientRect().width ?? 0;
    if (result && own > MOST) result.style.fontSize = `${(RESULT * MOST) / own}px`;
    const size = { w: Math.max(said.offsetWidth, Math.min(own, MOST)), h: said.offsetHeight };
    untrack(() => asking.settle(size, false));
  });
  /** It moves only once it stood somewhere: to under a curve that comes later. */
  let stood = $state(false);
  $effect(() => { if (!place || !answer) { stood = false; return; } const timer = setTimeout(() => (stood = true), 300); return () => clearTimeout(timer); });
  const left = $derived(place ? place.x * view.zoom + view.x : 0), middle = $derived(place ? place.y * view.zoom + view.y : 0);
  /** Under a curve what is said begins at its foot, else it stands about its middle. */
  const top = $derived(graph ? Math.min(middle + GRAPH.h / 2 + UNDER, height - 2 * LINE - 12) : middle);
</script>

{#if question}
  <div class="asked" class:going={question.going} class:light>
    {#if question.loop}
      <svg aria-hidden="true"><path d={path(question.loop)} style:--from={`${question.width * view.zoom}px`} vector-effect="non-scaling-stroke" transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`} /></svg>
    {/if}
    {#if !answer}<span class="dot" role="status" aria-label="Rika is looking" style:left={`${asking.dot[0] * view.zoom + view.x}px`} style:top={`${asking.dot[1] * view.zoom + view.y}px`}></span>{/if}
    {#if graph}{#key graph}<AskGraph {asking} {graph} {view} left={left} top={middle - GRAPH.h / 2} shown={!!place} />{/key}{/if}
    {#if answer}
      {#if question.hand}<AskHand {asking} lines={question.hand} {left} {top} hangs={!!graph} text={`${answer.result} ${answer.says}`} />
      {:else}
        <div class="said" class:hangs={!!graph} class:placed={!!place} class:stood role="status" bind:this={said} style:left={`${left}px`} style:top={`${top}px`}>
          {#if answer.result}<div class="result">{@html setTex(printed(parsed(answer.result).parts))}</div>{/if}
          {#if answer.to}<p><a href={answer.to} onclick={() => asking.letGo(true)}>{answer.says}</a></p>
          {:else if answer.says}<p>{@html mathInline(answer.says)}</p>{/if}
        </div>
      {/if}
    {/if}
  </div>
{/if}

<style>
  .asked { --grey: #86868b; display: contents; }
  .asked.light { --grey: var(--subtle); }
  svg { position: absolute; inset: 0; z-index: 2; width: 100%; height: 100%; pointer-events: none; }
  path { fill: none; stroke: var(--read); stroke-width: 1.6px; stroke-linecap: round; stroke-linejoin: round; animation: thins 320ms ease-out; }
  @keyframes thins { from { stroke-width: var(--from); } }
  .dot { position: absolute; z-index: 2; width: 7px; height: 7px; margin: -3.5px; border-radius: 50%; background: var(--read); pointer-events: none; animation: waits 1.8s ease-in-out infinite alternate; }
  @keyframes waits { from { opacity: 0.25; } }
  .said { position: absolute; z-index: 2; width: 270px; translate: 0 -50%; color: var(--grey); font: 400 15px / 21px var(--font-ui); opacity: 0; pointer-events: none; }
  .said.hangs { translate: 0 0; }
  .said.placed { opacity: 1; animation: come 220ms ease-out; }
  .said.stood { transition: top 320ms ease-in-out, left 320ms ease-in-out, translate 320ms ease-in-out; }
  @keyframes come { from { opacity: 0; } }
  .result { width: max-content; margin-bottom: 10px; color: var(--read); font-size: 38px; line-height: 1; white-space: nowrap; }
  .said :global(.katex) { font-size: 1em; }
  .said :global(.frac-line) { border-color: currentColor; }
  p { margin: 0; text-wrap: pretty; }
  a { color: inherit; pointer-events: auto; text-decoration-thickness: 1px; text-underline-offset: 4px; }
  .going > :global(*) { opacity: 0 !important; transition: opacity 200ms ease-out; animation: none; pointer-events: none; }
  @media (prefers-reduced-motion: reduce) { path, .dot, .said { animation: none !important; transition: none !important; } }
  :global(:root[data-motion="reduced"]) :is(path, .dot, .said) { animation: none !important; transition: none !important; }
</style>
