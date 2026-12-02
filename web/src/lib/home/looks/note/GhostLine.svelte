<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Feedback from "./Feedback.svelte";
  import Glyph from "./Glyph.svelte";
  import { noteLook } from "./look.svelte";
  import { noteTitle } from "../../../quickNotes";
  import { when } from "./notes";

  /**
   * E, a ghost line that grows (Material's big clock type): at rest a large placeholder on
   * one hairline over the newest notes in quiet type; focused or holding text, the line
   * grows into a raised sheet that takes the tile, its Enter key shown in the corner.
   */
  let { id }: WidgetLookProps = $props();
  const { feed, draft, dictation, submit, keydown } = noteLook();
  let focused = $state(false);
  const open = $derived(focused || draft.ready);
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="in" class:open>
    <h3 {id}>Quick note</h3>
    <form onsubmit={submit}>
      <textarea
        class="br-note"
        bind:value={draft.text}
        rows="1"
        onkeydown={keydown}
        onfocus={() => (focused = true)}
        onblur={() => (focused = false)}
        aria-label="Quick note"
        placeholder="Jot something…"
        enterkeyhint="done"
      ></textarea>
      {#if open}<kbd class="key" title="Enter saves"><Glyph name="enter" size={15} /><span class="sr-only">Enter saves</span></kbd>{/if}
    </form>
    {#if feed.newest.length}
      <ul aria-label="Recent quick notes">
        {#each feed.newest.slice(0, 4) as note (note.id)}
          <li><span class="body">{noteTitle(note.body)}</span><time datetime={note.created_at}>{when(note.created_at)}</time></li>
        {/each}
      </ul>
    {/if}
    <span class="foot">{feed.today} today</span>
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
    gap: 14px;
    color: var(--tile-ink, var(--ink));
  }
  h3 {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  form {
    position: relative;
    isolation: isolate;
    flex: none;
    display: flex;
    flex-direction: column;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--tile-muted, var(--hairline));
  }
  /* The raised sheet fades in behind the grown field. */
  form::before {
    content: "";
    position: absolute;
    z-index: -1;
    inset: -8px -10px;
    border-radius: var(--tile-inner-radius, 20px);
    background: var(--tile-well, color-mix(in srgb, var(--ink) 8%, transparent));
    opacity: 0;
    transition: opacity var(--motion-ms) var(--motion-ease);
  }
  textarea {
    min-height: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--tile-ink, var(--ink));
    font: 400 clamp(22px, 9cqi, 34px) / 1.2 var(--font-ui);
    letter-spacing: -0.02em;
    resize: none;
    field-sizing: content;
  }
  textarea::placeholder {
    color: var(--tile-muted, var(--muted));
  }
  textarea:focus-visible {
    outline: none; /* the grown sheet's ring (form:focus-within) stands for it */
  }
  form:focus-within::before {
    box-shadow: inset 0 0 0 2px var(--tile-accent, var(--accent));
  }
  ul {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
    overflow: hidden;
    transition: opacity var(--motion-ms) var(--motion-ease);
  }
  li {
    flex: none;
    display: flex;
    gap: 12px;
    color: var(--tile-muted, var(--muted));
    font: 400 var(--fs-control) / 1.3 var(--font-ui);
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
    font: 500 var(--fs-label) / 1.3 var(--font-code);
  }
  .foot {
    display: none;
    margin-top: auto;
    color: var(--tile-muted, var(--muted));
    font: 500 var(--fs-control) var(--font-ui);
  }
  /* Open: the line becomes the sheet and takes the tile; the recents step back. */
  .open form {
    flex: 1 1 auto;
    min-height: 0;
    border-bottom-color: transparent;
    padding: 6px 4px 34px;
  }
  .open form::before {
    opacity: 1;
  }
  .open textarea {
    flex: 1 1 auto;
    field-sizing: fixed;
  }
  .open ul {
    flex: none;
    opacity: 0.5;
  }
  .open li:nth-child(n + 2) {
    display: none;
  }
  .key {
    position: absolute;
    right: 4px;
    bottom: 4px;
    display: grid;
    place-items: center;
    width: 30px;
    height: 26px;
    border-radius: 8px;
    background: var(--tile-well-hi, color-mix(in srgb, var(--ink) 16%, transparent));
    color: var(--tile-ink, var(--ink));
  }
  /* A small square: the count of today's notes instead of the recents. */
  @container (max-width: 279px) {
    ul {
      display: none;
    }
    .foot {
      display: block;
    }
    .open .foot {
      display: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    form::before,
    ul {
      transition: none;
    }
  }
  :global(:root[data-motion="reduced"]) form::before,
  :global(:root[data-motion="reduced"]) ul {
    transition: none;
  }
</style>
