<script lang="ts">
  import { fade } from "../dither";
  import type { Acts } from "./acts";
  import EventDelete from "./EventDelete.svelte";
  import TaskCheck from "./TaskCheck.svelte";
  import { onBand } from "./palette";
  import { insetOf, ROOMY, type Box } from "./sheet";
  import { toneOf, wordTone } from "./stage";

  /**
   * One event or to-do. What has a length is a band in its colour: solid under its words, then dots that thin out to
   * where it ends. What lasts all day is words. The whole of it is pressed or dragged; its box ticks, its x deletes.
   */
  let { box, acts, shift = 0, ratio }: {
    box: Box;
    acts: Acts;
    /** How far down its parent begins on the page. */
    shift?: number;
    ratio: number;
  } = $props();
  const item = $derived(box.item);
  const event = $derived(acts.event(item.of));
  const task = $derived(acts.task(item.of));
  const tone = $derived(toneOf(box));
  const ground = $derived(box.look === "word" ? "" : box.solid >= box.h ? tone
    : `linear-gradient(${tone} 0 0) 0 0 / 100% ${box.solid}px no-repeat, ${fade(box.h, box.solid, tone, ratio).css}`);
  const side = $derived(box.look === "band" ? `${insetOf(box.w)}px` : "0px");
  const ink = $derived(box.look === "word" ? `var(--${wordTone(box)})` : onBand(tone));
  const free = $derived(!!event && !acts.locked(event));
  const deletable = $derived(!!task || free);
</script>

{#snippet words()}
  {#each box.words.name as line, n (n)}<span>{line}</span>{/each}{#each box.words.when as line, n (n)}<span class="when">{#if box.words.start}{box.words.start}<span class="end">{line.slice(box.words.start.length)}</span>{:else}{line}{/if}</span>{/each}
{/snippet}

{#if item.faint}
  <div class="thing {box.look === "band" ? "field" : "bare"} faint" class:task={item.kind === "task"} aria-hidden="true"
    style:left={`${box.x}px`} style:top={`${box.y - shift}px`} style:width={`${box.w}px`} style:height={`${box.h}px`} style:--side={side} style:--tone={tone} style:--on={ink} style:background={ground}>
    {#if item.kind === "task"}<i class="box"></i>{/if}<span class="words" class:beside={box.words.beside}>{@render words()}</span>
  </div>
{:else}
  <div class="thing {box.look === "band" ? "field" : "bare"}" class:task={!!task} class:past={item.past} class:done={item.done} class:picked={acts.picked === item.of} class:low={box.w < 56} class:wide={box.w > ROOMY} class:deletable
    data-event={item.of} role="group" aria-label={item.title}
    style:left={`${box.x}px`} style:top={`${box.y - shift}px`} style:width={`${box.w}px`} style:height={`${box.h}px`} style:--side={side} style:--tone={tone} style:--on={ink} style:background={ground}>
    {#if task}<TaskCheck {task} ontoggle={() => acts.tick(task)} />{/if}
    <button type="button" class="words" class:beside={box.words.beside} class:aside={box.words.beside && !box.words.start && box.w <= ROOMY} title={item.when ? `${item.title}, ${item.when}` : item.title}
      aria-label={event && !event.all_day ? `Edit ${item.title}, ${acts.times(event)}` : item.title} aria-current={acts.picked === item.of ? "true" : undefined}
      onclick={(click) => acts.open(item.of, click)}>{@render words()}</button>
    {#if deletable}<EventDelete title={item.title} ondelete={() => acts.remove(item.of)} />{/if}
    {#if free && item.to !== null}<span class="resize" aria-hidden="true"></span>{/if}
  </div>
{/if}

<style>
  .thing {
    --task-box: 14px;
    position: absolute;
    display: flex;
    gap: 6px;
    align-items: flex-start;
    color: var(--on);
    font-size: var(--thing);
    line-height: var(--thing-line);
    touch-action: none;
    user-select: none;
  }
  .field {
    padding: 2px 0 0 var(--side);
  }
  .words {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    padding: 0;
    border-radius: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
  }
  .words.beside {
    flex-direction: row;
    justify-content: space-between;
    padding-right: var(--side);
  }
  .wide .beside {
    padding-right: calc(var(--side) + 22px);
  }
  /* The line of the hour passes behind the words, which stand on their own piece of the band. */
  .field .words span {
    position: relative;
    z-index: 3;
    background: var(--tone);
    white-space: pre;
  }
  .field :global(.task-check) {
    z-index: 3;
  }
  .when {
    font-size: var(--thing-when);
  }
  /* While the x is there (EventDelete), a time beside the name steps aside for it (words.ts, ASIDE), or says only when it starts. */
  .aside .when {
    transition: translate var(--motion-ms) var(--motion-ease);
  }
  .end {
    transition: opacity var(--motion-ms) var(--motion-ease);
  }
  .deletable:is(:hover, :focus-within, .picked):global(:not(.dragging *)) .aside .when {
    translate: -22px;
  }
  .deletable:is(:hover, :focus-within, .picked):global(:not(.dragging *)) .end {
    opacity: 0;
  }
  /* All of a thing opens it. */
  button.words::after {
    content: "";
    position: absolute;
    inset: 0;
  }
  .words:focus-visible {
    outline: none;
  }
  .words:focus-visible::after {
    outline: 1px solid var(--ink);
    outline-offset: 2px;
  }
  .picked {
    outline: 2px solid var(--ink);
    outline-offset: 1px;
  }

  /* A to-do's box is written in the ink of its words, and stands at their first line. */
  .task :global(.task-check) {
    align-self: flex-start;
    height: var(--thing-line);
  }
  .field :global(.task-check input),
  .faint .box {
    --press-fill: var(--on);
    --press-ink: var(--tone);
    border: 1px solid var(--on);
    border-radius: min(4px, var(--r-panel));
  }
  .faint .box {
    flex: none;
    width: 14px;
    height: 14px;
    margin-top: 2px;
  }
  .done .words span:not(.when) {
    text-decoration: line-through;
  }
  /* The x on the thing's own colour. */
  .field :global(.event-x) {
    z-index: 4;
    color: var(--on);
  }
  .field :global(.event-x span) {
    background: var(--tone);
  }
  .field :global(.event-x:hover) {
    color: var(--on);
  }
  /* Narrower than the box and the x together, a to-do keeps its box; Delete and its editor delete it. */
  .low.task :global(.event-x) {
    display: none;
  }
  .resize {
    position: absolute;
    inset: auto 0 0;
    z-index: 2;
    height: 7px;
    cursor: ns-resize;
  }

  /* What lasts all day: its words on the page. */
  .bare {
    padding-top: 2px;
    white-space: pre;
  }
  .bare:hover {
    --on: var(--ink) !important;
  }
  .bare :global(.event-x span) {
    background: var(--canvas);
  }
  .faint {
    opacity: 0.55;
    pointer-events: none;
  }
</style>
