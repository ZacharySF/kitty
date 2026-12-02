<script lang="ts">
  import { tick } from "svelte";
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Glyph from "./Glyph.svelte";
  import Head from "./Head.svelte";
  import Note from "./Note.svelte";
  import { kindIcon, UpNext } from "./upNext.svelte";

  /**
   * A tile per item (Material home tiles): each item its own small tile tinted by its colour, a
   * late one in the warning colour; a tile opens its page. While the calendar is on, a round +
   * takes a new task for today (Enter adds it, Escape closes).
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = new UpNext();
  $effect(() => {
    void revision;
    void data.load();
  });
  let adding = $state(false);
  let draft = $state("");
  let field = $state<HTMLInputElement>();
  let plus = $state<HTMLButtonElement>();
  async function open() {
    adding = true;
    await tick();
    field?.focus();
  }
  async function close() {
    adding = false;
    draft = "";
    await tick();
    plus?.focus();
  }
  async function save() {
    if (await data.add(draft)) await close();
  }
</script>

<section class="home-widget look" aria-labelledby={id}>
  <Head {id} meta={data.rows?.length ? String(data.rows.length) : ""} />
  <Note {data} />
  {#if data.rows}
    <ul class="grid">
      {#each data.rows.slice(0, 6) as row (row.key)}
        <li class="item">
          <button type="button" class="cell" class:late={row.overdue} style:--tone={row.tone} onclick={() => data.open(row, onview)}>
            <span class="icon"><Icon name={kindIcon(row.kind)} size={18} /></span>
            <span class="text">
              <strong>{row.title}</strong>
              <small>{row.overdue ? "Overdue" : row.when}</small>
            </span>
          </button>
        </li>
      {/each}
      {#if data.canAdd}
        <li class="add" class:adding>
          {#if adding}
            <form onsubmit={(event) => { event.preventDefault(); void save(); }}>
              <input bind:this={field} bind:value={draft} aria-label="New task for today" placeholder="New task" maxlength="500" enterkeyhint="done"
                onkeydown={(event) => { if (event.key === "Escape") { event.preventDefault(); void close(); } }}
                onblur={() => { if (!draft.trim()) adding = false; }} />
            </form>
          {:else}
            <button type="button" class="fab" bind:this={plus} aria-label="Add a task" title="Add a task" onclick={open}><Glyph name="plus" size={22} /></button>
          {/if}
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
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: minmax(84px, auto);
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .item,
  .add {
    display: flex;
    min-width: 0;
  }
  .cell {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: start;
    gap: 8px;
    min-width: 0;
    padding: 12px;
    border: 0;
    border-radius: var(--tile-inner-radius);
    background: color-mix(in srgb, var(--tone) 22%, var(--tile-well));
    color: var(--tile-ink);
    text-align: left;
  }
  .cell.late {
    background: color-mix(in srgb, var(--warning) 28%, var(--tile-well));
  }
  .cell:hover {
    background: color-mix(in srgb, var(--tone) 32%, var(--tile-well));
  }
  .cell.late:hover {
    background: color-mix(in srgb, var(--warning) 38%, var(--tile-well));
  }
  .icon {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 999px;
    background: var(--tone);
    color: var(--solid-void, #141414);
  }
  .late .icon {
    background: var(--warning);
  }
  .text {
    display: grid;
    gap: 2px;
    width: 100%;
    min-width: 0;
  }
  strong {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    font: 600 13.5px / 1.25 var(--font-ui);
  }
  small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--tile-ink);
    font: 500 12px / 1.25 var(--font-ui);
  }
  .add {
    align-items: center;
    justify-content: center;
  }
  .add.adding {
    grid-column: 1 / -1;
  }
  form {
    flex: 1 1 auto;
  }
  input {
    box-sizing: border-box;
    width: 100%;
    height: 44px;
    padding: 0 14px;
    border: 1px solid var(--tile-muted);
    border-radius: 999px;
    background: var(--tile-well);
    color: var(--tile-ink);
    font: 500 14px var(--font-ui);
  }
  .fab {
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  /* Small: three tiles and the +. */
  @container (max-width: 319.98px) {
    .item:nth-child(n + 4) {
      display: none;
    }
    small {
      display: none;
    }
  }
  /* Medium and up: three across. */
  @container (min-width: 320px) {
    .grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .item:nth-child(n + 6) {
      display: none;
    }
  }
  @container (min-width: 560px) {
    .grid {
      grid-auto-rows: minmax(104px, auto);
      gap: 10px;
    }
    .item:nth-child(n + 6) {
      display: flex;
    }
    .cell {
      padding: 14px 16px;
    }
    strong {
      font-size: 15px;
    }
    small {
      font-size: 13px;
    }
  }
</style>
