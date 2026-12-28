<script lang="ts">
  import PageInk from "../ink/PageInk.svelte";
  import { groupBox } from "../ink/pageInk";
  import { penOn } from "../ink/pagePen";
  import { noteTitle } from "../quickNotes";
  import type { QuickDraft } from "./quickDraft.svelte";

  /** A quick note's words on a soft card in its colour, and what went wrong if they could not be saved. `small`: on Home's board. */
  let { draft, small = false, autofocus = false, onescape }: { draft: QuickDraft; small?: boolean; autofocus?: boolean; onescape?: () => void } = $props();

  let card = $state<HTMLElement>(), words = $state<HTMLTextAreaElement>(), wide = $state(0);
  /** How far the ink reaches from where the words begin; a narrower card shows it smaller. */
  const reach = $derived(draft.ink.reduce((most, group) => { const { x, y, w, h } = groupBox(group.strokes); return { x: Math.max(most.x, x + w), y: Math.max(most.y, y + h) }; }, { x: 1, y: 0 }));
  const edge = (side: "Left" | "Top") => (words ? parseFloat(getComputedStyle(words)[`padding${side}`]) : 0);
  const scale = $derived(wide ? Math.min(small ? 0.8 : 1, Math.max(0.2, (wide - 2 * edge("Left")) / reach.x)) : 1);
  $effect(() => {
    if (small || !card) return;
    return penOn(card.closest<HTMLElement>("[data-sheet]") ?? card, {
      get scale() { return scale; },
      under: async () => ({ id: "note", keeps: { at: 0, word: "" } }),
      written: () => ["note"],
      ink: () => draft.ink,
      origin: () => { const box = words!.getBoundingClientRect(); return [box.left + edge("Left"), box.top + edge("Top")]; },
      write: (ink) => draft.draw(ink.get("note")!),
      tapped: () => words!.focus({ preventScroll: true }),
    });
  });

  function focus(node: HTMLTextAreaElement) {
    if (!autofocus) return;
    node.focus({ preventScroll: true });
    node.setSelectionRange(node.value.length, node.value.length);
  }
  function keydown(event: KeyboardEvent) {
    if (event.key === "Escape" && onescape) { event.preventDefault(); onescape(); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void draft.flush(); }
  }
</script>

<article class="quick" class:small data-tint={draft.tint} data-quick-note={draft.note?.id} aria-label={`Quick note: ${noteTitle(draft)}`} bind:this={card} bind:clientWidth={wide}>
  <textarea class="text" bind:this={words} style:min-height={reach.y ? `${reach.y * scale + 2 * edge("Top")}px` : undefined} use:focus value={draft.body} oninput={(event) => draft.type(event.currentTarget.value)} onblur={() => void draft.flush()} onkeydown={keydown}
    placeholder="Write it down…" aria-label="Quick note text" spellcheck="true"></textarea>
  {#if draft.ink.length}<PageInk ink={draft.ink} {scale} text={`${small} ${wide}`} origin={() => [words!.offsetLeft + edge("Left"), words!.offsetTop + edge("Top")]} />{/if}
  {#if draft.status === "conflict"}
    <div class="problem" role="alert"><span>Changed in another window.</span>
      <button type="button" class="button" onclick={() => void draft.resolve(false)}>Load latest</button><button type="button" class="button" onclick={() => void draft.resolve(true)}>Keep mine</button></div>
  {:else if draft.status === "error"}
    <div class="problem" role="alert"><span>{draft.message}</span><button type="button" class="button" onclick={() => void draft.retry()}>Retry</button></div>
  {/if}
</article>

<style>
  .quick { position: relative; display: flex; flex-direction: column; min-height: 0; overflow: auto; border-radius: var(--r-card); background: color-mix(in srgb, var(--tone) 15%, transparent); }
  /* A note keeps the colour it was given in every theme, so these are colours and not tokens. */
  [data-tint="rose"] { --tone: #ee8fb3; }
  [data-tint="lilac"] { --tone: #b09af0; }
  [data-tint="sky"] { --tone: #7fb8f2; }
  [data-tint="mint"] { --tone: #7fd6ab; }
  [data-tint="honey"] { --tone: #ecc06a; }
  [data-tint="frost"] { --tone: #b9b9b9; }
  /* Outranks the shared field: the text is the card. */
  :global(:root body) .quick .text {
    display: block;
    flex: 1;
    width: 100%;
    min-height: 220px;
    padding: 24px 28px;
    border: 0;
    border-radius: 0;
    background: none;
    resize: none;
    field-sizing: content;
    font: 400 19px / 1.6 var(--font-ui);
    letter-spacing: -0.005em;
    caret-color: var(--accent);
  }
  /* Over the text a strip to take the note by, as over a paper one's glue. */
  .small { padding-top: 14px; border-radius: var(--r-panel); }
  :global(:root body) .small .text { min-height: 0; padding: 0 16px 14px; font-size: 15px; line-height: 1.5; }
  .text:focus-visible { outline: none; box-shadow: none; }
  .problem { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 10px 28px 16px; }
  .problem span { flex: 1; min-width: 160px; overflow-wrap: anywhere; }
  @media (max-width: 760px) { :global(:root body) .quick .text { padding: 18px 20px; } .problem { padding-inline: 20px; } }
</style>
