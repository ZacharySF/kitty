<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import Note from "./Note.svelte";
  import { kindIcon, UpNext } from "./upNext.svelte";

  /**
   * Pill rows, round action: each item a rounded row with its kind's glyph, its title and when,
   * and one round button at the end: a check for a task or reminder, play for cards and Math;
   * an event shows how many days away it is instead.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = new UpNext();
  $effect(() => {
    void revision;
    void data.load();
  });
</script>

<section class="home-widget look" aria-labelledby={id}>
  <Head {id} meta={data.rows?.length ? String(data.rows.length) : ""} />
  <Note {data} />
  {#if data.rows?.length}
    <ul>
      {#each data.rows.slice(0, 6) as row (row.key)}
        {@const verb = data.verb(row)}
        <li class:late={row.overdue} style:--tone={row.tone}>
          <span class="glyph"><Icon name={kindIcon(row.kind)} size={19} /></span>
          <button type="button" class="what" onclick={() => data.open(row, onview)}>
            <strong>{row.title}</strong>
            <small>{data.line(row)}</small>
          </button>
          {#if verb === "Open"}
            <span class="days">{data.figure(row).big}</span>
          {:else}
            <button type="button" class="act" aria-label={`${verb === "Done" ? "Mark done" : "Start"}: ${row.title}`} title={verb === "Done" ? "Mark done" : "Start"}
              aria-disabled={data.pending.has(row.key)} onclick={() => data.act(row, onview)}><Glyph name={verb === "Done" ? "check" : "play"} /></button>
          {/if}
        </li>
      {/each}
    </ul>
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
  ul {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 10px;
    min-height: 52px;
    padding: 4px 6px 4px 14px;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .glyph {
    display: grid;
    color: color-mix(in srgb, var(--tone) 70%, var(--tile-ink));
  }
  li.late .glyph,
  li.late small {
    color: var(--warning);
  }
  .what {
    display: grid;
    gap: 2px;
    min-width: 0;
    padding: 4px 0;
    border: 0;
    background: none;
    color: var(--tile-ink);
    text-align: left;
  }
  .what:hover strong {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  strong,
  small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  strong {
    font: 600 14px / 1.25 var(--font-ui);
  }
  small {
    color: var(--tile-muted);
    font: 500 12.5px / 1.25 var(--font-ui);
  }
  .act {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .days {
    display: grid;
    place-items: center;
    min-width: 40px;
    color: var(--tile-accent-ink);
    font: 600 15px / 1 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  /* A small tile holds three rows. */
  @container (max-width: 319.98px) {
    li:nth-child(n + 4) {
      display: none;
    }
  }
  @container (min-width: 560px) {
    li {
      min-height: 60px;
    }
    strong {
      font-size: 15.5px;
    }
    small {
      font-size: 13px;
    }
    .act {
      width: 46px;
      height: 46px;
    }
  }
</style>
