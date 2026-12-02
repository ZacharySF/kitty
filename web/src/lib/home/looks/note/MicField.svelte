<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Feedback from "./Feedback.svelte";
  import Listening from "./Listening.svelte";
  import Mic from "./Mic.svelte";
  import { noteLook } from "./look.svelte";
  import { noteTitle } from "../../../quickNotes";
  import { when } from "./notes";

  /**
   * D, the mic beside the field: voice first, a large round mic (as iOS's round toggles)
   * beside the newest note and the field. While it listens, the running time and the
   * microphone's level stand over the field the words land in. Without the voice module
   * the field and the newest note take the tile.
   */
  let { id }: WidgetLookProps = $props();
  const { feed, draft, dictation, submit, keydown } = noteLook();
  const latest = $derived(feed.newest[0]);
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="in" class:voice={dictation.available}>
    <div class="mic"><Mic {dictation} text={draft.text} /></div>
    <div class="side">
      <header>
        <h3 {id}>Quick note</h3>
        <span class="meta">{feed.today} today</span>
      </header>
      {#if dictation.active}
        <Listening {dictation} bars={14} />
      {:else if latest}
        <span class="last"><span class="body">{noteTitle(latest.body)}</span><time datetime={latest.created_at}>{when(latest.created_at)}</time></span>
      {/if}
      <form onsubmit={submit}>
        <input
          class="br-note"
          bind:value={draft.text}
          onkeydown={keydown}
          aria-label="Quick note"
          placeholder={dictation.active ? "Listening…" : "Type a note"}
          autocomplete="off"
          enterkeyhint="done"
          title="Enter saves"
        />
      </form>
      <Feedback {feed} {dictation} />
    </div>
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
    align-items: center;
    gap: 18px;
    color: var(--tile-ink, var(--ink));
    --mic-size: clamp(72px, 30cqi, 148px);
    --clock-size: 36px;
    --levels-h: 30px;
  }
  .mic {
    flex: none;
    display: grid;
  }
  .in:not(.voice) .mic {
    display: none;
  }
  .side {
    flex: 1 1 auto;
    align-self: stretch;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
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
  .last {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
    overflow: hidden;
  }
  .body {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    color: var(--tile-ink, var(--ink));
    font: 500 17px/1.3 var(--font-ui);
  }
  time {
    color: var(--tile-muted, var(--muted));
    font: 500 var(--fs-label) var(--font-code);
  }
  form {
    margin-top: auto;
    display: flex;
  }
  input {
    flex: 1 1 auto;
    min-width: 0;
    height: 52px;
    padding: 0 18px;
    border: 0;
    border-radius: 999px;
    background: var(--tile-well, color-mix(in srgb, var(--ink) 8%, transparent));
    color: var(--tile-ink, var(--ink));
    font: 500 var(--fs-control) var(--font-ui);
  }
  input::placeholder {
    color: var(--tile-muted, var(--muted));
  }
  /* A small square: the mic on top, the field at the foot, the title for screen readers only. */
  @container (max-width: 279px) {
    .in {
      flex-direction: column;
      align-items: stretch;
      gap: 12px;
      --mic-size: clamp(64px, 40cqi, 112px);
      --clock-size: 28px;
    }
    .mic {
      flex: 1 1 auto;
      min-height: 0;
      place-items: center;
    }
    .side {
      flex: none;
      align-self: auto;
    }
    .in.voice header,
    .in.voice .last {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    input {
      height: 46px;
      padding: 0 14px;
      text-align: center;
    }
  }
</style>
