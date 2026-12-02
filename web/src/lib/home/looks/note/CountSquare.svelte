<script lang="ts">
  import { tick } from "svelte";
  import type { WidgetLookProps } from "../types";
  import Feedback from "./Feedback.svelte";
  import Glyph from "./Glyph.svelte";
  import Week from "./Week.svelte";
  import { noteLook } from "./look.svelte";
  import { noteTitle } from "../../../quickNotes";

  /**
   * F, the count square: at rest a big count of today's notes, a week of bars and a round
   * "+" (as Material's stock tile). The "+" turns the tile into the field; Enter (or the
   * check) saves and the count takes it, Escape goes back with the text kept.
   */
  let { id }: WidgetLookProps = $props();
  const { feed, draft, dictation, submit, keydown } = noteLook();
  const latest = $derived(feed.newest[0]);
  let capturing = $state(false);
  let plus = $state<HTMLButtonElement>();

  async function close() {
    capturing = false;
    await tick();
    plus?.focus();
  }
  async function save(event: SubmitEvent) {
    if (await submit(event)) await close();
  }
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="in" class:capturing>
    <h3 {id} class="sr-only">Quick note</h3>
    <div class="top">
      <span class="count"><span class="n">{feed.today}</span><span class="unit">today</span></span>
      <div class="bars"><Week week={feed.week} /></div>
    </div>
    {#if capturing}
      <form onsubmit={save}>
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
          {@attach (node) => node.focus()}
          aria-label="Quick note"
          placeholder="Jot something…"
          enterkeyhint="done"
        ></textarea>
        <button class="fab" aria-label="Save note" title="Save note (Enter)"><Glyph name="check" size={26} stroke={2.4} /></button>
      </form>
    {:else}
      {#if latest}<span class="last">{noteTitle(latest.body)}</span>{/if}
      <button type="button" class="fab" bind:this={plus} aria-label="New note" title="New note" onclick={() => (capturing = true)}>
        <Glyph name="plus" size={28} stroke={2.2} />
      </button>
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
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    color: var(--tile-ink, var(--ink));
    --fab: 60px;
    --week-h: 80px;
  }
  .top {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
  }
  .count {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .n {
    font-family: var(--tile-number-font, var(--font-code));
    font-weight: var(--tile-number-weight, 600);
    letter-spacing: var(--tile-number-tracking, -0.05em);
    font-size: clamp(56px, 22cqi, 104px);
    line-height: 0.85;
    font-variant-numeric: tabular-nums;
  }
  .unit {
    color: var(--tile-muted, var(--muted));
    font: 500 var(--fs-control) / 1 var(--font-ui);
  }
  .bars {
    display: none;
  }
  /* The newest note on the FAB's line, left of it. */
  .last {
    flex: none;
    margin-right: calc(var(--fab) + 16px);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--tile-ink, var(--ink));
    font: 500 var(--fs-control) / var(--fab) var(--font-ui);
  }
  .fab {
    position: absolute;
    right: 0;
    bottom: 0;
    display: grid;
    place-items: center;
    width: var(--fab);
    height: var(--fab);
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--tile-accent, var(--accent));
    color: var(--tile-on-accent, var(--solid-void, var(--surface)));
    cursor: pointer;
    transition: transform var(--motion-ms) var(--motion-ease);
  }
  .fab:active {
    transform: scale(0.94);
  }
  /* No note yet: the "+" still sits in the corner, under the count. */
  .in:not(.capturing):not(:has(.last)) .top {
    margin-bottom: calc(var(--fab) + 4px);
  }
  /* Capturing: the field takes the tile, the FAB its save. On a narrow tile the count steps aside. */
  .capturing .top {
    display: none;
  }
  form {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
  }
  textarea {
    flex: 1 1 auto;
    min-height: 0;
    padding: 14px 16px calc(var(--fab) + 8px);
    border: 0;
    border-radius: var(--tile-inner-radius, 20px);
    background: var(--tile-well, color-mix(in srgb, var(--ink) 8%, transparent));
    color: var(--tile-ink, var(--ink));
    font: 500 18px/1.3 var(--font-ui);
    resize: none;
  }
  textarea::placeholder {
    color: var(--tile-muted, var(--muted));
  }
  form .fab {
    right: 8px;
    bottom: 8px;
    --fab: 52px;
  }
  @container (min-width: 300px) {
    .bars {
      display: block;
    }
  }
  @container (min-width: 460px) {
    .in {
      --fab: 64px;
      --week-h: 96px;
      --week-bar: 18px;
    }
    .capturing .top {
      display: flex;
      flex: none;
      --week-h: 56px;
    }
    .capturing .n {
      font-size: 56px;
    }
    textarea {
      font-size: 22px;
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
