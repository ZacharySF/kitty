<script lang="ts">
  import { fade } from "../dither";
  import type { Acts } from "./acts";
  import EventDelete from "./EventDelete.svelte";
  import TaskCheck from "./TaskCheck.svelte";
  import { onBand } from "./palette";
  import { insetOf, ROOMY, type Box } from "./sheet";
  import { toneOf } from "./stage";

  /**
   * One event or to-do. What has a length is a band in its colour: solid under its words, then dots that thin out to
   * where it ends. In a month it is one line. The whole of it is pressed or dragged; its box ticks, its x deletes.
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
  const ground = $derived(box.look === "line" ? "" : box.solid >= box.h ? tone
    : `linear-gradient(${tone} 0 0) 0 0 / 100% ${box.solid}px no-repeat, ${fade(box.h, box.solid, tone, ratio).css}`);
  const side = $derived(box.look === "band" ? `${insetOf(box.w)}px 0` : undefined);
  const free = $derived(!!event && !acts.locked(event));
</script>

{#snippet words()}
  {#each box.words.name as line, n (n)}<span>{line}</span>{/each}{#each box.words.when as line, n (n)}<span class="when">{line}</span>{/each}
{/snippet}

{#if item.faint}
  <div class="thing {box.look === "band" ? "field" : "stroke"} faint" class:task={item.kind === "task"} aria-hidden="true"
    style:left={`${box.x}px`} style:top={`${box.y - shift}px`} style:width={`${box.w}px`} style:height={`${box.h}px`} style:padding-inline={side} style:--tone={tone} style:--on={onBand(tone)} style:background={ground}>
    {#if item.kind === "task"}<i class="box"></i>{/if}<span class="words" class:beside={box.words.beside}>{@render words()}</span>
  </div>
{:else}
  <div class="thing {box.look === "band" ? "field" : "stroke"}" class:task={!!task} class:past={item.past} class:done={item.done} class:picked={acts.picked === item.of} class:low={box.w < 56} class:wide={box.w > ROOMY}
    data-event={item.of} role="group" aria-label={item.title}
    style:left={`${box.x}px`} style:top={`${box.y - shift}px`} style:width={`${box.w}px`} style:height={`${box.h}px`} style:padding-inline={side} style:--tone={tone} style:--on={onBand(tone)} style:background={ground}>
    {#if task}<TaskCheck {task} ontoggle={() => acts.tick(task)} />{/if}
    <button type="button" class="words" class:beside={box.words.beside} title={item.when ? `${item.title}, ${item.when}` : item.title}
      aria-label={event && !event.all_day ? `Edit ${item.title}, ${acts.times(event)}` : item.title} aria-current={acts.picked === item.of ? "true" : undefined}
      onclick={(click) => acts.open(item.of, click)}>{@render words()}</button>
    {#if task || free}<EventDelete title={item.title} ondelete={() => acts.remove(item.of)} />{/if}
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
    padding-top: 2px;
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
    padding-right: 6px;
  }
  .wide .beside {
    padding-right: 28px;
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

  /* A month's line: a stroke of its colour, its name. */
  .stroke {
    --task-box: 12px;
    padding-left: 9px;
    color: var(--ink);
    font-size: var(--thing-when);
    line-height: calc(var(--thing-line) - 1px);
    white-space: pre;
  }
  .stroke.task {
    padding-left: 0;
  }
  .stroke:not(.task)::before {
    content: "";
    position: absolute;
    inset: 1px auto 1px 0;
    width: 2px;
    background: var(--tone);
  }
  .stroke.past {
    color: var(--subtle);
  }
  .stroke :global(.event-x span) {
    background: var(--canvas);
  }
  .faint {
    opacity: 0.55;
    pointer-events: none;
  }
</style>
