<script lang="ts">
  import type { WidgetLookProps } from "../types";
  import Feedback from "./Feedback.svelte";
  import Glyph from "./Glyph.svelte";
  import Listening from "./Listening.svelte";
  import Mic from "./Mic.svelte";
  import Week from "./Week.svelte";
  import { noteLook } from "./look.svelte";

  /**
   * The default quick note: the count square (F), a big count of today's notes beside a
   * week of bars, over the field with the round mic beside it (D). While a note is
   * dictated the count gives way to the running time and the microphone's level.
   */
  let { id }: WidgetLookProps = $props();
  const { feed, draft, dictation, submit, keydown } = noteLook();
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="in">
    <header>
      <span class="badge" aria-hidden="true"><Glyph name="note" size={16} /></span>
      <h3 {id}>Quick note</h3>
    </header>
    {#if dictation.active}
      <div class="hero"><Listening {dictation} bars={20} /></div>
    {:else}
      <div class="hero">
        <span class="count"><span class="n">{feed.today}</span><span class="unit">today</span></span>
        <div class="bars"><Week week={feed.week} /></div>
      </div>
    {/if}
    <form class="capture" onsubmit={submit}>
      <input
        class="br-note"
        bind:value={draft.text}
        onkeydown={keydown}
        aria-label="Quick note"
        placeholder={dictation.active ? "Listening…" : "Jot something…"}
        autocomplete="off"
        enterkeyhint="done"
        title="Enter saves"
      />
      <Mic {dictation} text={draft.text} />
    </form>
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
    --mic-size: 52px;
    --week-h: 64px;
    --clock-size: 40px;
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
  .hero {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
  }
  .count {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
  }
  .n {
    font-family: var(--tile-number-font, var(--font-code));
    font-weight: var(--tile-number-weight, 600);
    letter-spacing: var(--tile-number-tracking, -0.05em);
    font-size: clamp(56px, 20cqi, 96px);
    line-height: 0.85;
    font-variant-numeric: tabular-nums;
    color: var(--tile-ink, var(--ink));
  }
  .unit {
    color: var(--tile-muted, var(--muted));
    font: 500 var(--fs-control) / 1 var(--font-ui);
  }
  .bars {
    display: none;
  }
  .capture {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  input {
    flex: 1 1 auto;
    min-width: 0;
    height: var(--mic-size);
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
  /* Room for the week: the bars beside the count. */
  @container (min-width: 300px) {
    .bars {
      display: block;
    }
  }
  /* A wide tile: a larger mic and week. */
  @container (min-width: 460px) {
    .in {
      --mic-size: 60px;
      --week-h: 84px;
      --week-bar: 18px;
      --clock-size: 52px;
    }
  }
  /* A small square: the count, then the field; the mic a little smaller. */
  @container (max-width: 220px) {
    .in {
      --mic-size: 44px;
    }
    input {
      padding: 0 12px;
    }
  }
</style>
