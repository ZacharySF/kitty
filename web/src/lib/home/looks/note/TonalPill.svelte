<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Feedback from "./Feedback.svelte";
  import Glyph from "./Glyph.svelte";
  import { noteLook } from "./look.svelte";
  import { noteTitle } from "../../../quickNotes";
  import { when } from "./notes";

  /**
   * A, Material You: a tall tonal pill field and a round FAB that saves (a "+" until there is
   * something to save), the newest notes under it as nested tonal shapes: chips on a mid
   * tile, rows with their time on a wide one. A note opens the Quick notes view.
   */
  let { id, onview }: WidgetLookProps = $props();
  const { feed, draft, dictation, submit, keydown } = noteLook();
  let field = $state<HTMLInputElement>();
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="in">
    <header>
      <span class="badge" aria-hidden="true"><Glyph name="note" size={15} /></span>
      <h3 {id}>Quick note</h3>
      <span class="meta">{feed.today} today</span>
    </header>
    <form onsubmit={(event) => { if (!draft.ready) { event.preventDefault(); field?.focus(); } else void submit(event); }}>
      <input
        bind:this={field}
        class="br-note"
        bind:value={draft.text}
        onkeydown={keydown}
        aria-label="Quick note"
        placeholder="Jot something…"
        autocomplete="off"
        enterkeyhint="done"
      />
      <button class="fab" class:hot={draft.ready} aria-label="Save note" title="Save note (Enter)">
        <Glyph name={draft.ready ? "send" : "plus"} size={24} stroke={2.2} />
      </button>
    </form>
    {#if feed.newest.length}
      <ul class="recent" aria-label="Recent quick notes">
        {#each feed.newest.slice(0, 3) as note (note.id)}
          <li>
            <button type="button" title="Open Quick notes" onclick={() => onview?.("quick-notes")}>
              <span class="body">{noteTitle(note.body)}</span><time datetime={note.created_at}>{when(note.created_at)}</time>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    <Feedback {feed} {dictation} />
  </div>
</section>

<style>
  .look {
    container-type: inline-size;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .in {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
    color: var(--tile-ink, var(--ink));
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
  }
  .badge {
    flex: none;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--tile-accent, var(--accent));
    color: var(--tile-on-accent, var(--solid-void, var(--surface)));
  }
  h3 {
    margin: 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: var(--tile-title-font, 600 var(--fs-subheading) / 1.2 var(--font-ui));
    color: var(--tile-title-ink, var(--tile-ink, var(--ink)));
  }
  .meta {
    margin-left: auto;
    flex: none;
    color: var(--tile-muted, var(--muted));
    font: 500 var(--fs-label) / 1 var(--font-ui);
  }
  form {
    flex: none;
    display: flex;
    gap: 10px;
  }
  input {
    flex: 1 1 auto;
    min-width: 0;
    height: 60px;
    padding: 0 22px;
    border: 0;
    border-radius: 999px;
    background: var(--tile-well, color-mix(in srgb, var(--ink) 8%, transparent));
    color: var(--tile-ink, var(--ink));
    font: 500 17px var(--font-ui);
  }
  input::placeholder {
    color: var(--tile-muted, var(--muted));
  }
  .fab {
    flex: none;
    display: grid;
    place-items: center;
    width: 60px;
    height: 60px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--tile-well-hi, color-mix(in srgb, var(--ink) 16%, transparent));
    color: var(--tile-ink, var(--ink));
    cursor: pointer;
    transition: transform var(--motion-ms) var(--motion-ease);
  }
  .fab.hot {
    background: var(--tile-accent, var(--accent));
    color: var(--tile-on-accent, var(--solid-void, var(--surface)));
  }
  .fab:active {
    transform: scale(0.94);
  }
  /* The newest notes: the first three as chips in one row, shrinking to fit. */
  .recent {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
    overflow: hidden;
  }
  .recent li {
    flex: 0 1 auto;
    min-width: 0;
  }
  .recent button {
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: 100%;
    min-height: 36px;
    padding: 0 14px;
    border: 0;
    border-radius: 999px;
    background: var(--tile-well, color-mix(in srgb, var(--ink) 8%, transparent));
    color: var(--tile-ink, var(--ink));
    font: 500 var(--fs-label) / 1.2 var(--font-ui);
    text-align: left;
    cursor: pointer;
  }
  .body {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  time {
    display: none;
    flex: none;
    margin-left: auto;
    color: var(--tile-muted, var(--muted));
    font: 500 var(--fs-label) var(--font-code);
  }
  /* A wide tile: rows with their time, nested shapes (rounder at the ends of the stack). */
  @container (min-width: 460px) {
    .recent {
      flex-direction: column;
      align-items: stretch;
      gap: 4px;
    }
    .recent li {
      flex: none;
    }
    /* Two rows: the tile is no taller than its row. */
    .recent li:nth-child(n + 3) {
      display: none;
    }
    .recent li:nth-child(2) button {
      border-radius: 8px 8px 20px 20px;
    }
    .recent button {
      width: 100%;
      min-height: 40px;
      padding: 0 18px;
      border-radius: 8px;
      font-size: var(--fs-control);
    }
    .recent li:first-child button {
      border-radius: 20px 20px 8px 8px;
    }
    .recent li:last-child button {
      border-radius: 8px 8px 20px 20px;
    }
    .recent li:only-child button {
      border-radius: 20px;
    }
    time {
      display: block;
    }
  }
  /* A small square: the field fills the width, the FAB becomes a wide pill under it. */
  @container (max-width: 279px) {
    .meta,
    .recent {
      display: none;
    }
    form {
      flex: 1 1 auto;
      flex-direction: column;
      gap: 8px;
    }
    input {
      flex: 1 1 auto;
      height: auto;
      min-height: 48px;
      border-radius: var(--tile-inner-radius, 22px);
      padding: 0 16px;
      font-size: var(--fs-control);
    }
    .fab {
      width: 100%;
      height: 48px;
      border-radius: 999px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .fab {
      transition: none;
    }
  }
  :global(:root[data-motion="reduced"]) .fab {
    transition: none;
  }
</style>
