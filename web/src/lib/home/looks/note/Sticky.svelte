<script lang="ts">
  import { tick } from "svelte";
  import type { WidgetLookProps } from "../types";
  import Feedback from "./Feedback.svelte";
  import Glyph from "./Glyph.svelte";
  import { noteLook } from "./look.svelte";
  import { when } from "./notes";

  /**
   * B, the last note as a sticky (iOS StandBy's one big thing): the newest note in large type
   * on a sticky, the two before it peeking out under it (their first line on a wide tile).
   * "New note" turns the sticky into the field, in that same large type; Enter saves it as
   * the new top sticky, Escape (or leaving it empty) goes back.
   */
  let { id, onview }: WidgetLookProps = $props();
  const { feed, draft, dictation, submit, keydown } = noteLook();
  let writing = $state(false);
  let opener = $state<HTMLButtonElement>();
  const last = $derived(feed.newest[0]);
  const earlier = $derived(writing ? feed.newest.slice(0, 2) : feed.newest.slice(1, 3));

  async function close() {
    writing = false;
    await tick();
    opener?.focus();
  }
  async function save(event: SubmitEvent) {
    if (await submit(event)) await close();
  }
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="in">
    <form class="sheet" onsubmit={save}>
      <header>
        <h3 {id}>Quick note</h3>
        {#if writing}<span class="at">Now</span>{:else if last}<time class="at" datetime={last.created_at}>{when(last.created_at)}</time>{/if}
      </header>
      {#if writing}
        <textarea
          class="br-note"
          bind:value={draft.text}
          onkeydown={(event) => {
            keydown(event);
            if (event.key === "Escape" && !event.defaultPrevented) {
              event.preventDefault();
              void close();
            }
          }}
          onblur={() => { if (!draft.ready) writing = false; }}
          {@attach (node) => node.focus()}
          aria-label="Quick note"
          placeholder="New note"
          enterkeyhint="done"
          title="Enter saves"
        ></textarea>
      {:else}
        {#if last}
          <button type="button" class="last" title="Open Quick notes" onclick={() => onview?.("quick-notes")}><span>{last.body}</span></button>
        {/if}
        <button type="button" class="new" bind:this={opener} onclick={() => (writing = true)}>
          <Glyph name="plus" size={18} stroke={2.2} /><span>New note</span>
        </button>
      {/if}
    </form>
    {#each earlier as note, index (note.id)}
      <span class="peek" class:deep={index === 1} aria-hidden="true"></span>
    {/each}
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
    color: var(--tile-ink, var(--ink));
    /* The sticky is the tile's raised shape with a touch of the sticky-note hue (the tile's
       ink stays AA on it); the sheets under it are its quieter steps. */
    --sticky: color-mix(in srgb, var(--warning) 14%, var(--tile-well-hi, var(--surface-raised)));
    --sticky-under: color-mix(in srgb, var(--warning) 10%, var(--tile-well, var(--surface)));
    --sticky-deep: var(--tile-well, var(--surface));
  }
  .sheet {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px 16px 12px;
    border-radius: var(--tile-inner-radius, 22px) var(--tile-inner-radius, 22px) var(--tile-inner-radius, 22px) 8px;
    background: var(--sticky);
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 24px;
  }
  h3 {
    margin: 0;
    font: var(--tile-title-font, 600 var(--fs-subheading) / 1.2 var(--font-ui));
    color: var(--tile-ink, var(--ink)); /* on the sticky, not the tile: the muted title ink would sit too close to it */
  }
  .at {
    margin-left: auto;
    color: var(--tile-ink, var(--ink));
    font: 600 var(--fs-label) var(--font-code);
  }
  .last,
  textarea {
    flex: 1 1 auto;
    min-height: 0;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--tile-ink, var(--ink));
    font: 500 clamp(18px, 5.5cqi, 28px) / 1.2 var(--font-ui);
    letter-spacing: -0.015em;
    text-align: left;
  }
  .last {
    display: flex;
    align-items: flex-start;
    overflow: hidden;
    cursor: pointer;
  }
  .last span {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    white-space: pre-line;
  }
  textarea {
    resize: none;
  }
  textarea::placeholder {
    color: var(--tile-muted, var(--muted));
  }
  .new {
    flex: none;
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 14px 0 10px;
    border: 0;
    border-radius: 999px;
    background: var(--tile-accent, var(--accent));
    color: var(--tile-on-accent, var(--solid-void, var(--surface)));
    font: 600 var(--fs-control) var(--font-ui);
    cursor: pointer;
  }
  /* The sheets under the top one: their edges. */
  .peek {
    flex: none;
    height: 7px;
    margin: 0 14px;
    border-radius: 0 0 12px 12px;
    background: var(--sticky-under);
  }
  .peek.deep {
    margin: 0 28px;
    background: var(--sticky-deep);
  }
  /* A small square: a shorter "New note" that is only its "+". */
  @container (max-width: 279px) {
    .last span {
      -webkit-line-clamp: 3;
      line-clamp: 3;
    }
    .new {
      width: 32px;
      padding: 0;
      justify-content: center;
    }
    .new span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    h3 {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .at {
      margin-left: 0;
    }
  }
</style>
