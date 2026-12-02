<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import Note from "./Note.svelte";
  import { kindIcon, kindPlural, UpNext, type Row } from "./upNext.svelte";

  /**
   * Grouped by kind (an iOS control list): one row per kind with its icon on a circle of its
   * colour, how many, and its status (how many are late, else when the first is); on a wide
   * tile each kind lists its items. Tasks done today close the list.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = new UpNext();
  $effect(() => {
    void revision;
    void data.load();
  });
  /** Kinds in the order their first item comes, each with its items. */
  const groups = $derived.by(() => {
    const found = new Map<string, Row[]>();
    for (const row of data.rows ?? []) found.set(row.kind, [...(found.get(row.kind) ?? []), row]);
    return [...found].map(([kind, rows]) => ({ kind, rows, late: rows.filter((row) => row.overdue).length }));
  });
</script>

<section class="home-widget look" aria-labelledby={id}>
  <Head {id} meta={data.rows?.length ? String(data.rows.length) : ""} />
  <Note {data} />
  {#if groups.length}
    <ul class="groups">
      {#each groups as group (group.kind)}
        <li style:--tone={group.rows[0].tone}>
          <button type="button" class="row" onclick={() => data.open(group.rows[0], onview)}>
            <span class="disc"><Icon name={kindIcon(group.kind)} size={17} /></span>
            <span class="what">
              <strong>{kindPlural(group.kind)}</strong>
              <small class:late={group.late}>{group.late ? `${group.late} overdue` : group.rows[0].when}</small>
            </span>
            <span class="n">{group.rows.length}</span>
          </button>
          <ul class="items">
            {#each group.rows as row (row.key)}
              <li class:late={row.overdue}>
                <button type="button" onclick={() => data.open(row, onview)}><span class="title">{row.title}</span><time>{row.overdue ? "Overdue" : row.when}</time></button>
              </li>
            {/each}
          </ul>
        </li>
      {/each}
      {#if data.today.done}
        <li class="done" style:--tone="var(--success)">
          <div class="row">
            <span class="disc"><Glyph name="check" size={17} /></span>
            <span class="what"><strong>Done</strong><small>{data.today.done} today</small></span>
          </div>
        </li>
      {/if}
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
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .groups {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
  .row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 44px;
    padding: 2px 0;
    border: 0;
    background: none;
    color: var(--tile-ink);
    text-align: left;
  }
  button.row:hover strong {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .disc {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 999px;
    background: var(--tone);
    color: var(--solid-void, #141414);
  }
  .what {
    display: grid;
    gap: 1px;
    min-width: 0;
  }
  strong {
    font: 600 14px / 1.25 var(--font-ui);
  }
  small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--tile-muted);
    font: 500 12.5px / 1.25 var(--font-ui);
  }
  small.late {
    color: var(--warning);
  }
  .n {
    font-family: var(--tile-number-font);
    font-weight: var(--tile-number-weight);
    font-size: 22px;
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  /* Items show only on a wide tile. */
  .items {
    display: none;
  }
  /* Small: four kinds, no counts. */
  @container (max-width: 319.98px) {
    .groups > li:nth-child(n + 5),
    .n {
      display: none;
    }
  }
  /* Medium: two columns of kinds. */
  @container (min-width: 320px) {
    .groups {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 16px;
    }
  }
  /* Large: one column, each kind with its items. */
  @container (min-width: 560px) {
    .groups {
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
    }
    .groups > li {
      padding: 8px 0;
    }
    .groups > li + li {
      border-top: 1px solid var(--tile-well);
    }
    .row small {
      display: none;
    }
    .items {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
      padding: 4px 0 0 46px;
    }
    .items button {
      display: flex;
      align-items: baseline;
      gap: 10px;
      width: 100%;
      min-height: 30px;
      padding: 4px 0;
      border: 0;
      background: none;
      color: var(--tile-ink);
      font: 400 14px / 1.3 var(--font-ui);
      text-align: left;
    }
    .items button:hover .title {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .done .row small {
      display: block;
    }
  }
  .title {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  time {
    flex: none;
    color: var(--tile-muted);
    font: 500 12.5px / 1.3 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  .items .late time {
    color: var(--warning);
  }
</style>
