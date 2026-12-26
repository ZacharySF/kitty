<script lang="ts">
  import type { Desk } from "./desk.svelte";
  import { trouble } from "./parts";
  import Rich from "./Rich.svelte";

  /** Every shared line against every resume: a filled cell prints that line there. */
  let { desk }: { desk: Desk } = $props();
  const board = $derived(desk.board);
  const columns = $derived((desk.start?.versions ?? []).filter((one) => board?.docs[one.id]));
  $effect(() => {
    void desk.layBoard();
    return () => (desk.board = null);
  });
  function open(id: string) {
    desk.tab = "lines";
    void desk.open(id);
  }
</script>

<div class="board" style:--columns={columns.length}>
  {#if board}
    <div class="row head">
      <span></span>
      {#each columns as one (one.id)}<button type="button" class="column choice" title={`Open ${one.title}`} onclick={() => open(one.id)}><b>{one.title}</b><small>{trouble(desk.standing[one.id])}</small></button>{/each}
    </div>
    <div class="lines">
      {#each board.blocks as block (block.name)}
        <h2>{block.title}</h2>
        {#each block.lines as line (line.name)}
          <div class="row">
            <button type="button" class="say" title={line.text.replaceAll("**", "")} onclick={() => desk.openLine(block, line)}><Rich text={line.text} /></button>
            {#each columns as one (one.id)}
              {@const on = board.docs[one.id].entries[block.name]?.names.includes(line.name) ?? false}
              <button type="button" class="cell" role="checkbox" aria-checked={on} aria-label={`${line.text.slice(0, 60)}: ${one.title}`} onclick={() => void desk.flip(one.id, block, line, !on)}><i></i></button>
            {/each}
          </div>
        {/each}
      {/each}
      {#if !board.blocks.length}<p>These resumes share no lines yet. A copy shares the lines of the resume it was made from only when they stand in a common file.</p>{/if}
    </div>
  {/if}
</div>

<style>
  /* The names stand over the lines, not on them: a glass panel has no one colour that would hide a line behind a name. */
  .board {
    display: grid;
    grid-template: auto minmax(0, 1fr) / minmax(calc(242px + var(--columns) * 64px), 1fr);
    min-width: 0;
    height: 100%;
    overflow: auto hidden;
  }
  /* The last column stops short of the edge, clear of the scroll bar over it; one that takes room takes it above, too. */
  .head,
  .lines {
    padding: 0 12px 0 10px;
    scrollbar-gutter: stable;
  }
  .lines {
    overflow: hidden auto;
    padding-bottom: 32px;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(220px, 1fr) repeat(var(--columns), minmax(64px, 92px));
    border-radius: min(8px, var(--r-card));
  }
  .row:not(.head):is(:hover, :focus-within) {
    background: color-mix(in srgb, var(--ink) 4%, transparent);
  }
  .head {
    overflow: hidden;
  }
  .column {
    display: grid;
    align-content: end;
    gap: 2px;
    margin-top: 8px;
    padding: 8px 0;
    border-radius: min(8px, var(--r-card));
    background: none;
    text-align: center;
  }
  .column b {
    font-size: var(--fs-label);
    font-weight: 550;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }
  small {
    color: var(--warning);
    font-size: var(--fs-label);
  }
  h2 {
    margin: 0;
    padding: 22px 10px 4px;
    font-size: calc(var(--fs-control) + 2.5px);
    font-weight: 650;
  }
  .row > :global(.say.say) {
    padding: 6px 16px 6px 10px;
    overflow: hidden;
    color: var(--muted);
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }
  .row:hover > :global(.say) {
    color: var(--ink);
  }
  .cell {
    display: grid;
    place-items: center;
    padding: 0;
    background: none;
  }
  .cell i {
    width: calc(100% - 14px);
    height: 18px;
    border-radius: min(5px, var(--r-panel));
  }
  .row:is(:hover, :focus-within) .cell i {
    background: var(--wash);
  }
  .row .cell[aria-checked="true"] i {
    background: color-mix(in srgb, var(--accent) 62%, transparent);
  }
  .row .cell:is(:hover, :focus-visible) i {
    background: color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .row .cell[aria-checked="true"]:is(:hover, :focus-visible) i {
    background: var(--accent);
  }
  p {
    max-width: 60ch;
    padding: 24px 10px;
  }
</style>
