<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import Note from "./Note.svelte";
  import { UpNext } from "./upNext.svelte";

  /**
   * Day ring and checklist (iOS rings): today's tasks done as a share of a ring, the count inside,
   * and the checklist beside or under it; ticking a task or reminder off finishes it, and a task
   * done fills the ring.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = new UpNext();
  $effect(() => {
    void revision;
    void data.load();
  });
  const total = $derived(data.today.done + data.today.open);
  const share = $derived(total ? Math.round((data.today.done / total) * 100) : 0);
</script>

<section class="home-widget look" aria-labelledby={id}>
  <Head {id} meta={data.rows?.length ? String(data.rows.length) : ""} />
  <Note {data} />
  {#if data.rows}
    <div class="layout">
      <div class="ringbox">
        <svg class="ring" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="42" pathLength="100" class="track" />
          {#if share}<circle cx="50" cy="50" r="42" pathLength="100" class="fill" stroke-dasharray={`${share} 100`} />{/if}
        </svg>
        <span class="mid" role="img" aria-label={total ? `${data.today.done} of ${total} tasks done today` : "No tasks due today"}>
          <b>{data.today.done}{#if total}<i>/{total}</i>{/if}</b>
        </span>
      </div>
      {#if data.rows.length}
        <ul>
          {#each data.rows as row (row.key)}
            <li class:late={row.overdue}>
              {#if data.canFinish(row)}
                <button type="button" class="check" aria-label={`Mark done: ${row.title}`} title="Mark done" aria-disabled={data.pending.has(row.key)}
                  onclick={() => data.finish(row)}><Glyph name="check" size={15} /></button>
              {:else}
                <span class="check other" aria-hidden="true"></span>
              {/if}
              <button type="button" class="title" onclick={() => data.open(row, onview)}>{row.title}</button>
              <time>{row.overdue ? "Overdue" : row.when}</time>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</section>

<style>
  .look {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    color: var(--tile-ink);
    container-type: inline-size;
  }
  .layout {
    display: grid;
    gap: 12px;
    align-items: center;
    min-width: 0;
  }
  .ringbox {
    position: relative;
    display: grid;
    place-items: center;
    justify-self: center;
    width: 120px;
    aspect-ratio: 1;
  }
  .ring {
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
  }
  circle {
    fill: none;
    stroke-width: 10;
    stroke-linecap: round;
  }
  .track {
    stroke: var(--tile-well);
  }
  .fill {
    stroke: var(--success);
  }
  .mid {
    position: absolute;
    display: grid;
    place-items: center;
  }
  .mid b {
    font-family: var(--tile-number-font);
    font-weight: var(--tile-number-weight);
    font-size: 30px;
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .mid i {
    color: var(--tile-muted);
    font-style: normal;
    font-size: 0.6em;
  }
  ul {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: 26px minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    min-height: 44px;
  }
  li + li {
    border-top: 1px solid var(--tile-well);
  }
  .check {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 2px solid color-mix(in srgb, var(--success) 70%, var(--tile-muted));
    border-radius: 999px;
    background: transparent;
    color: transparent;
  }
  button.check:hover,
  button.check:focus-visible {
    color: var(--success);
  }
  .check.other {
    border-style: dashed;
    border-color: var(--tile-muted);
  }
  .title {
    min-width: 0;
    overflow: hidden;
    padding: 4px 0;
    border: 0;
    background: none;
    color: var(--tile-ink);
    font: 400 14.5px / 1.3 var(--font-ui);
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  time {
    color: var(--tile-muted);
    font: 500 12.5px / 1.3 var(--font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .late time {
    color: var(--warning);
  }
  /* Small: the ring, then the one thing next. */
  @container (max-width: 319.98px) {
    li:nth-child(n + 2) {
      display: none;
    }
  }
  /* Medium: the ring on the left, three rows on the right. */
  @container (min-width: 320px) {
    .layout {
      grid-template-columns: auto minmax(0, 1fr);
      gap: 20px;
    }
    .ringbox {
      width: clamp(120px, 34cqi, 168px);
    }
    .mid b {
      font-size: 34px;
    }
    li:nth-child(n + 4) {
      display: none;
    }
  }
  /* Large: every row beside a bigger ring. */
  @container (min-width: 560px) {
    .layout {
      align-items: start;
    }
    li:nth-child(n + 4) {
      display: grid;
    }
    li:nth-child(n + 7) {
      display: none;
    }
  }
</style>
