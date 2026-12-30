<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Pad from "../ink/Pad.svelte";
  import { PAST, piece } from "../ink/piece";
  import { mathInline } from "../math/tex";
  import { emptyDocument } from "../notesCanvas";
  import type { Scope } from "./exam";
  import type { ExamPage } from "./pages";
  import { ask, levels, openParts, printed, type Part, type Problem } from "./problem";

  /**
   * A problem he solved, with other numbers and room to work it. The short line at the right edge lays his old page beside
   * it, and what comes out now, each result level with the line it answers. What he writes here is on none of his pages.
   */
  let { scope, pages, w, h, paper }: { scope: Scope; pages: ExamPage[]; w: number; h: number; paper: string } = $props();
  /** As drawn: the problem's corner, his old page from the middle on, and the results before it. */
  const LEFT = 60, TOP = 34, OLD = { x: 800, y: 96, foot: 70, most: 0.6 }, RESULTS = 200, APART = 27;
  let doc = $state.raw(emptyDocument()), shown = $state.raw<{ part: Part; problem: Problem } | null>(null), beside = $state(false), says = $state(""), looking = $state(false);
  let left = untrack(() => openParts(pages));

  // ── The next one ─────────────────────────────────────────────────────────
  const KEPT = "kitty.exam.problems", name = untrack(() => `${scope.course} ${scope.to}`);
  const turns = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(KEPT) ?? "{}"); } catch { return {}; } };
  /** How many he had: the next time it goes on after them. */
  let turn = turns()[name] ?? 0;
  let gone = false;
  async function next() {
    if (looking) return;
    [shown, beside, says, looking, doc] = [null, false, "", true, emptyDocument()];
    try {
      while (left.length && !gone) {
        const part = left[turn % left.length], problem = await ask(part, Math.floor(turn / left.length));
        if (gone) return;
        if (!problem) { left = left.filter((one) => one !== part); continue; }
        turn += 1;
        try { localStorage.setItem(KEPT, JSON.stringify(Object.fromEntries([...Object.entries(turns()).filter(([key]) => key !== name).slice(-39), [name, turn]]))); } catch { /* It begins again the next time. */ }
        shown = { part, problem };
        return;
      }
      says = "None of these pages has a problem whose numbers come out.";
    } catch (cause) { says = (cause as Error).message; }
    finally { looking = false; }
  }
  onMount(() => { void next(); return () => { gone = true; }; });

  // ── His old page ─────────────────────────────────────────────────────────
  const x = $derived(Math.max(LEFT + 260 + RESULTS, Math.min(OLD.x, w - 420)));
  const old = $derived.by(() => {
    if (!shown) return null;
    const { part, problem } = shown, { l, t, r, b } = part.room, at = { x: l, y: t, w: r - l, h: b - t };
    const scale = Math.min(OLD.most, (w - x - 50) / Math.max(1, at.w), (h - OLD.y - OLD.foot) / Math.max(1, at.h));
    return { elements: part.elements, at, scale, y: levels(problem.results, part, scale, APART) };
  });
  function key(event: KeyboardEvent) {
    if (event.key.toLowerCase() !== "m" || event.ctrlKey || event.metaKey || event.altKey || !shown) return;
    event.preventDefault();
    beside = !beside;
  }
</script>

<svelte:window onkeydown={key} />

<div class="room">
  <Pad bind:doc label="Room to work the problem" />
  {#if shown}
    <p class="problem" data-by="rika">{@html printed(shown.problem)}</p>
    {#if old}
      <section class="old" class:on={beside} inert={!beside} aria-label="Your page and the results" style:left={`${x - RESULTS - 20}px`}>
        <div class="page" style:left={`${RESULTS + 20 - PAST}px`} style:top={`${OLD.y - PAST}px`}><canvas use:piece={{ ...old, paper }}></canvas></div>
        <ol>{#each shown.problem.results as result, i}<li style:top={`${OLD.y + old.y[i]}px`}>{@html mathInline(result.text)}</li>{/each}</ol>
        <button type="button" class="next" onclick={() => void next()}>Next</button>
      </section>
      <button type="button" class="edge" aria-label="Your page and the results" aria-keyshortcuts="M" title="Your page and the results · M" aria-expanded={beside} onclick={() => (beside = !beside)}></button>
    {/if}
  {:else if looking}<span class="dot" role="status" aria-label="Rika is looking"></span>
  {:else if says}<p class="problem" role="status">{says}</p>{/if}
</div>

<style>
  .room { position: absolute; inset: 0; overflow: hidden; }
  .problem { position: absolute; top: 34px; left: 60px; z-index: 3; width: min(640px, calc(100% - 120px)); margin: 0; color: #86868b; font: 400 17px / 26px var(--font-ui); text-wrap: pretty; pointer-events: none; animation: come 350ms ease-out; }
  .problem :global(b) { color: #beafea; font-weight: 400; }
  .problem :global(.katex) { font-size: 1.05em; }
  .old { position: absolute; top: 0; right: 0; bottom: 0; z-index: 3; background: var(--solid-void); opacity: 0; transform: translateX(40px); transition: opacity 350ms ease, transform 350ms ease, visibility 0s 350ms; visibility: hidden; }
  .old.on { opacity: 1; transform: none; transition-delay: 0s; visibility: visible; }
  .page { position: absolute; opacity: 0.5; }
  canvas { display: block; }
  ol { margin: 0; padding: 0; list-style: none; }
  li { position: absolute; left: 20px; color: #beafea; font: 400 17px / 26px var(--font-ui); white-space: nowrap; translate: 0 -50%; }
  .next { position: absolute; bottom: 24px; left: 20px; padding: 0; background: none; color: #86868b; font: 400 15px / 22px var(--font-ui); }
  .next:is(:hover, :focus-visible) { color: var(--ink); }
  .edge { position: absolute; top: 50%; right: 0; z-index: 4; display: grid; place-items: center; width: 24px; height: 72px; padding: 0; translate: 0 -50%; background: none; }
  .edge::before { content: ""; width: 2px; height: 32px; background: var(--subtle); }
  .edge:is(:hover, :focus-visible)::before { background: var(--ink); }
  .dot { position: absolute; top: 44px; left: 60px; z-index: 3; width: 7px; height: 7px; border-radius: 50%; background: #beafea; animation: waits 1.8s ease-in-out infinite alternate; }
  @keyframes waits { from { opacity: 0.25; } }
  @keyframes come { from { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .problem, .dot { animation: none; } .old { transition: none; } }
  :global(:root[data-motion="reduced"]) :is(.problem, .dot) { animation: none; }
  :global(:root[data-motion="reduced"]) .old { transition: none; }
</style>
