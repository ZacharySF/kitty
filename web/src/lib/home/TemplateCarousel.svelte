<script lang="ts">
  import { Badge } from "@nunera/bracket";
  import Icon from "../Icon.svelte";
  import TemplatePreview from "./TemplatePreview.svelte";
  import type { PreviewStyle } from "./templatePick";
  import type { Template, TemplateId } from "./templates";

  /**
   * The gallery's Carousel view, after the theme carousel (Ctrl + Y): one big preview in the
   * middle, its neighbours peeking. ← and → (or a click on a neighbour) move round the shown
   * templates, Enter or a double click uses the middle one. Only transform and opacity move,
   * and nothing slides under reduced motion.
   */
  let { templates, selected = $bindable(), suggested = "", style, disabled = false, onuse }: {
    templates: Template[]; selected: TemplateId; suggested?: TemplateId; style: PreviewStyle; disabled?: boolean; onuse: (template: Template) => void;
  } = $props();

  let strip = $state<HTMLElement>();
  const index = $derived(Math.max(0, templates.findIndex((item) => item.id === selected)));
  const centred = $derived(templates[index]);

  /** Where a card sits from the middle, the short way round. */
  function offset(at: number) {
    const count = templates.length;
    let distance = at - index;
    if (distance > count / 2) distance -= count;
    if (distance < -count / 2) distance += count;
    return distance;
  }
  function step(by: number, focus = true) {
    if (!templates.length) return;
    const next = templates[(index + by + templates.length) % templates.length];
    selected = next.id;
    if (focus) strip?.querySelector<HTMLElement>(`[data-template="${next.id}"]`)?.focus();
  }
  function key(event: KeyboardEvent) {
    const steps: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (event.key === "Enter") {
      if (centred && !disabled) onuse(centred);
    } else if (event.key in steps) step(steps[event.key]);
    else if (event.key === "Home" || event.key === "End") step((event.key === "Home" ? 0 : templates.length - 1) - index);
    else return;
    event.preventDefault();
  }
</script>

<div class="carousel">
  <!-- Each radio is a focus stop (roving tabindex); the group only routes the arrow keys. -->
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="strip" role="radiogroup" aria-label="Templates" bind:this={strip} onkeydown={key}>
    {#each templates as template, at (template.id)}
      {@const away = offset(at)}
      <button type="button" role="radio" class="card" class:far={Math.abs(away) > 1} data-template={template.id}
        aria-checked={at === index} aria-label={template.name} tabindex={at === index ? 0 : -1}
        style:--away={away} style:--distance={Math.min(Math.abs(away), 2)}
        onclick={() => (selected = template.id)} ondblclick={() => { if (!disabled) onuse(template); }}>
        {#if style === "names"}
          <span class="words"><span class="name">{template.name}</span><span class="about">{template.about}</span></span>
        {:else}
          <TemplatePreview {template} plain={style === "blocks"} />
        {/if}
      </button>
    {/each}
  </div>
  {#if centred}
    <div class="caption">
      <button type="button" class="icon-button" aria-label="Previous template" title="Previous template (←)" tabindex="-1" onclick={() => step(-1, false)}><span class="back"><Icon name="arrow" size={16} /></span></button>
      <span class="text">
        <span class="name">{centred.name}{#if centred.id === suggested}<Badge class="suggested" label="Suggested" size="sm" />{/if}</span>
        <span class="about">{centred.about}</span>
        <span class="count">{index + 1} of {templates.length}</span>
      </span>
      <button type="button" class="icon-button" aria-label="Next template" title="Next template (→)" tabindex="-1" onclick={() => step(1, false)}><Icon name="arrow" size={16} /></button>
    </div>
  {/if}
</div>

<style>
  .carousel {
    --strip-h: min(38cqi, 44dvh, 420px);
    display: grid;
    gap: 12px;
    min-width: 0;
    container-type: inline-size;
  }
  /* The middle card is up to 56% of the strip and never taller than it, so a wide dialog keeps its Use in sight; its neighbours sit one card-width and a gap away. */
  .strip {
    position: relative;
    height: var(--strip-h);
    overflow: clip;
  }
  .card {
    position: absolute;
    top: 50%;
    left: 50%;
    width: min(56cqi, calc(var(--strip-h) * 1.5));
    padding: 0;
    border: 0;
    border-radius: var(--r-item);
    background: none;
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    opacity: calc(1 - var(--distance) * 0.55);
    transform: translate(calc(-50% + var(--away) * 106%), -50%) scale(calc(1 - var(--distance) * 0.14));
    transition: transform var(--motion-ms) var(--motion-ease), opacity var(--motion-ms) var(--motion-ease);
  }
  .card.far {
    opacity: 0;
    visibility: hidden;
  }
  .card[aria-checked="true"] :global(.preview),
  .card[aria-checked="true"] .words {
    border-color: var(--ink);
    box-shadow: 0 0 0 1px var(--ink);
  }
  .card :global(.preview) {
    font-size: 11px;
  }
  .words {
    display: grid;
    align-content: center;
    gap: 6px;
    aspect-ratio: 16 / 10;
    padding: 18px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-item);
    background: var(--canvas);
  }
  .caption {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
  }
  .text {
    display: grid;
    justify-items: center;
    gap: 2px;
    text-align: center;
    min-width: 0;
  }
  .name {
    font: 600 var(--fs-control) / 1.3 var(--font-ui);
    overflow-wrap: anywhere;
  }
  .name :global(.suggested) {
    margin-left: 6px;
    vertical-align: 1px;
  }
  .about {
    color: var(--muted);
    font-size: var(--fs-label);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .count {
    color: var(--muted);
    font: var(--fs-label) var(--font-code);
    font-variant-numeric: tabular-nums;
  }
  .back {
    display: inline-flex;
    transform: scaleX(-1);
  }
</style>
