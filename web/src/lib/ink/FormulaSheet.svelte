<script lang="ts" module>
  import type { Bounds, CanvasElement } from "../notesCanvas";
  /** A box on a page of the class, and what it holds. */
  export type Formula = { page: number; title: string; box: CanvasElement; elements: CanvasElement[]; at: Bounds };
</script>

<script lang="ts">
  import Icon from "../Icon.svelte";
  import { drawInk, isStroke, pagePainter, emptyDocument } from "../notesCanvas";
  import OverflowMenu from "../ui/OverflowMenu.svelte";

  /**
   * The formulas of a class in his own hand, on a narrow sheet at the right edge. It holds nothing itself: it is drawn from
   * the boxes on the class's pages. At rest it is a short grey line, which is pointed at, pressed or reached with F.
   */
  let { name, formulas, paper, open = $bindable(), landing = null, removed, onpick, onremove, onundo, onprint, onsave, onleave }: {
    name: string;
    formulas: Formula[];
    /** The colour of the page. */
    paper: string;
    open: boolean;
    /** The box whose copy is still on its way here. */
    landing?: string | null;
    /** Taken off a moment ago, where it stood. */
    removed: { formula: Formula; index: number } | null;
    onpick: (formula: Formula) => void;
    onremove: (formula: Formula, index: number) => void;
    onundo: () => void;
    onprint: () => void;
    onsave: () => void;
    /** Escape: the page has the keys again. */
    onleave: () => void;
  } = $props();

  /** The mouse has moved on the sheet. Only then it can leave it: the sheet also slides out from under a mouse that stands still. */
  let visited = false;
  $effect(() => { if (open) visited = false; });
  // The line opens where something moves on it: a mouse left lying there while the pen writes would open it again and again.
  /** How wide a formula is here at most, and its scale. */
  const ROOM = 244, MOST = 0.5;
  /** As thick as a fine pen, however small the formula is. */
  const FINE = 2.4;
  const scaleOf = ({ at }: Formula) => Math.min(ROOM / Math.max(1, at.w), MOST);
  /** Ink reaches a little past the line it was written on. */
  const PAST = 4;
  function draws(canvas: HTMLCanvasElement, formula: Formula) {
    const paint = ({ at, elements }: Formula) => {
      const ratio = window.devicePixelRatio || 1, scale = scaleOf(formula), ctx = canvas.getContext("2d")!;
      canvas.width = Math.ceil((at.w * scale + 2 * PAST) * ratio);
      canvas.height = Math.ceil((at.h * scale + 2 * PAST) * ratio);
      ctx.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * (PAST - at.x * scale), ratio * (PAST - at.y * scale));
      const painter = pagePainter({ ...emptyDocument(), elements }, new Map(), "", paper);
      for (const e of elements) {
        if (isStroke(e)) drawInk(ctx, { ...e, width: Math.min(e.width, FINE) / scale }, paper);
        else painter.draw(ctx, e, scale);
      }
    };
    paint(formula);
    return { update: paint };
  }
  let list = $state<HTMLElement>(), edge = $state<HTMLButtonElement>(), sheet = $state<HTMLElement>();
  /** Where the copy of a box comes to lie, on the screen. */
  export function placeOf(id: string): DOMRect | undefined {
    const canvas = list?.querySelector<HTMLElement>(`[data-box="${id}"] canvas`);
    canvas?.scrollIntoView({ block: "nearest" });
    return canvas?.getBoundingClientRect();
  }
  /** With the keys: the sheet opens and takes the focus, and gives it back. */
  export function toggle() {
    open = !open;
    if (open) requestAnimationFrame(() => (list?.querySelector<HTMLElement>("button") ?? sheet)?.focus({ preventScroll: true }));
    else onleave();
  }
  const rows = $derived.by(() => {
    const all: { formula: Formula; gone: boolean }[] = formulas.map((formula) => ({ formula, gone: false }));
    if (removed) all.splice(removed.index, 0, { formula: removed.formula, gone: true });
    return all;
  });
  function keydown(event: KeyboardEvent) {
    if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); open = false; onleave(); return; }
    const all = [...(list?.querySelectorAll<HTMLElement>(".formula") ?? [])], at = all.indexOf(event.target as HTMLElement), step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (at < 0) return;
    if (step) { event.preventDefault(); all[at + step]?.focus(); }
    else if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); event.stopPropagation(); onremove(formulas[at], at); }
  }
</script>

{#if formulas.length || removed}
  <button type="button" class="edge" class:open bind:this={edge} aria-label="Formula sheet" aria-keyshortcuts="F" title="Formula sheet · F" aria-expanded={open} inert={open} onpointermove={() => (open = true)} onclick={toggle}></button>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (keys move between its formulas) -->
  <section class="sheet" class:open bind:this={sheet} aria-label="Formula sheet" tabindex="-1" inert={!open} onkeydown={keydown} onpointermove={() => (visited = true)}
    onpointerleave={(event) => { if (event.pointerType === "mouse" && visited && !landing && !sheet?.querySelector("[aria-expanded=true]")) open = false; }}>
    <header><h3>{name}</h3>
      <OverflowMenu label="Formula sheet actions" items={[{ label: "Print…", onselect: onprint }, { label: "Save as PDF", onselect: onsave }]} /></header>
    <ul bind:this={list}>
      {#each rows as { formula, gone }, i (formula.box.id)}
        <li data-box={formula.box.id} class:landing={landing === formula.box.id}>
          {#if gone}<p role="status"><span>Taken off</span><button type="button" class="text-button" onclick={onundo}>Undo</button></p>
          {:else}
            <button type="button" class="formula" aria-label={`Formula ${i + 1} on ${formula.title}`} title={formula.title} onclick={() => onpick(formula)}>
              {#if open || landing}<canvas use:draws={formula} style:width={`${formula.at.w * scaleOf(formula) + 2 * PAST}px`} style:height={`${formula.at.h * scaleOf(formula) + 2 * PAST}px`}></canvas>{/if}
            </button>
            <button type="button" class="icon-button" aria-label={`Take formula ${i + 1} off the sheet`} title="Take off" onclick={() => onremove(formula, i)}><Icon name="close" size={13} /></button>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .edge { position: absolute; top: 50%; right: 0; z-index: 3; display: grid; place-items: center; width: 14px; height: 64px; padding: 0; translate: 0 -50%; background: none; transition: opacity 320ms ease-out; }
  .edge::before { content: ""; width: 2px; height: 32px; background: var(--subtle); }
  .edge:is(:hover, :focus-visible)::before { background: var(--ink); }
  .edge.open { opacity: 0; }
  .sheet {
    position: absolute; top: 56px; right: 76px; bottom: 84px; z-index: 3;
    display: flex; flex-direction: column; width: min(284px, calc(100% - 100px));
    border: 1px solid var(--hairline); border-radius: min(10px, var(--r-panel)); background: var(--solid-void);
    opacity: 0; translate: 380px 0;
    transition: translate 320ms cubic-bezier(0.215, 0.61, 0.355, 1), opacity 213ms linear, visibility 0s 320ms;
    visibility: hidden;
  }
  .sheet.open { opacity: 1; translate: 0 0; visibility: visible; transition-delay: 0s; }
  .sheet:focus { outline: none; }
  header { display: flex; flex: none; align-items: flex-start; justify-content: space-between; height: 58px; padding: 10px 8px 0 20px; }
  h3 { margin: 5px 0 0; overflow: hidden; color: var(--subtle); font: 500 12px / 16px var(--font-ui); text-overflow: ellipsis; white-space: nowrap; }
  header > :global(*:last-child) { opacity: 0; transition: opacity var(--motion-ms, 160ms) var(--motion-ease, ease-out); }
  .sheet:is(:hover, :focus-within) header > :global(*:last-child) { opacity: 1; }
  ul { display: grid; flex: 1; gap: 26px; align-content: start; min-height: 0; margin: 0; padding: 0 12px 20px 16px; overflow: hidden auto; list-style: none; scrollbar-width: none; }
  li { position: relative; }
  li.landing { opacity: 0; }
  .formula { display: block; max-width: 100%; padding: 0; border-radius: var(--r-item); background: none; }
  .formula:hover { background: var(--wash); }
  canvas { display: block; }
  li > .icon-button { position: absolute; top: -8px; right: 0; opacity: 0; background: var(--solid-void); }
  li:is(:hover, :focus-within) > .icon-button { opacity: 1; }
  p { display: flex; align-items: center; justify-content: space-between; margin: 0; color: var(--subtle); }
  @media (prefers-reduced-motion: reduce) { .sheet, .edge { transition: none; } }
  :global(:root[data-motion="reduced"]) :is(.sheet, .edge) { transition: none; }
</style>
