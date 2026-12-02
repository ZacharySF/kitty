<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Feedback from "./Feedback.svelte";
  import Glyph from "./Glyph.svelte";
  import { noteLook } from "./look.svelte";
  import { noteTitle } from "../../../quickNotes";
  import { when } from "./notes";

  /**
   * C, pill rows with capture on top: stacked pill rows, the first one the field (a "+" in
   * front, a round save at the end once there is something to save), each row under it a
   * recent note that opens the Quick notes view.
   */
  let { id, onview }: WidgetLookProps = $props();
  const { feed, draft, dictation, submit, keydown } = noteLook();
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="in">
    <header>
      <h3 {id}>Quick note</h3>
      <span class="meta">{feed.today} today</span>
    </header>
    <form class="row capture" class:hot={draft.ready} onsubmit={submit}>
      <span class="lead" aria-hidden="true"><Glyph name="plus" size={20} stroke={2.2} /></span>
      <input
        class="br-note"
        bind:value={draft.text}
        onkeydown={keydown}
        aria-label="Quick note"
        placeholder="Jot something…"
        autocomplete="off"
        enterkeyhint="done"
        title="Enter saves"
      />
      {#if draft.ready}
        <button class="act" aria-label="Save note" title="Save note (Enter)"><Glyph name="send" size={18} stroke={2.4} /></button>
      {/if}
    </form>
    {#if feed.newest.length}
      <ul aria-label="Recent quick notes">
        {#each feed.newest.slice(0, 3) as note (note.id)}
          <li>
            <button type="button" class="row" title="Open Quick notes" onclick={() => onview?.("quick-notes")}>
              <span class="lead" aria-hidden="true"><Glyph name="note" size={18} /></span>
              <span class="body">{noteTitle(note.body)}</span>
              <time datetime={note.created_at}>{when(note.created_at)}</time>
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
    gap: 8px;
    color: var(--tile-ink, var(--ink));
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    padding: 0 4px;
  }
  h3 {
    margin: 0;
    font: var(--tile-title-font, 600 var(--fs-subheading) / 1.2 var(--font-ui));
    color: var(--tile-title-ink, var(--tile-ink, var(--ink)));
  }
  .meta {
    margin-left: auto;
    color: var(--tile-muted, var(--muted));
    font: 500 var(--fs-label) / 1 var(--font-code);
  }
  .row {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 46px;
    padding: 0 8px 0 14px;
    border: 0;
    border-radius: 999px;
    background: var(--tile-well, color-mix(in srgb, var(--ink) 8%, transparent));
    color: var(--tile-ink, var(--ink));
    font: 500 var(--fs-control) / 1.2 var(--font-ui);
    text-align: left;
    min-width: 0;
  }
  button.row {
    cursor: pointer;
  }
  /* The field's row is the raised one; it lights up while it is being typed in. */
  .capture {
    background: var(--tile-well-hi, color-mix(in srgb, var(--ink) 14%, transparent));
  }
  .capture:focus-within {
    box-shadow: inset 0 0 0 2px var(--tile-accent, var(--accent));
  }
  .lead {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    color: var(--tile-accent-ink, var(--accent));
  }
  input {
    flex: 1 1 auto;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--tile-ink, var(--ink));
    font: 500 var(--fs-control) var(--font-ui);
  }
  input:focus-visible {
    outline: none; /* the row draws the ring (.capture:focus-within) */
  }
  input::placeholder {
    color: var(--tile-muted, var(--muted));
  }
  .act {
    flex: none;
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--tile-accent, var(--accent));
    color: var(--tile-on-accent, var(--solid-void, var(--surface)));
    cursor: pointer;
  }
  ul {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
    overflow: hidden;
  }
  .body {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  time {
    flex: none;
    padding-right: 8px;
    color: var(--tile-muted, var(--muted));
    font: 500 var(--fs-label) var(--font-code);
  }
  /* Not wide: two notes under the field, no times. */
  @container (max-width: 459px) {
    li:nth-child(n + 3) {
      display: none;
    }
    time {
      display: none;
    }
  }
  /* A small square: the title for screen readers only. */
  @container (max-width: 279px) {
    header {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .row {
      height: 56px;
      gap: 8px;
      padding-left: 12px;
    }
  }
</style>
