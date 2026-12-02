<script lang="ts">
  import { rika } from "../../../rika/session.svelte";
  import type { Dictation } from "./dictation.svelte";
  import Glyph from "./Glyph.svelte";

  /**
   * The round mic beside a look's field: it dictates into the field (after `text`, what the
   * field holds) and, while listening, stops. Without the voice module there is no mic.
   * Sized by `--mic-size`; while Rika herself is listening it waits.
   */
  let { dictation, text }: { dictation: Dictation; text: string } = $props();
</script>

{#if dictation.available}
  <button
    type="button"
    class="mic"
    class:on={dictation.active}
    aria-label={dictation.active ? "Stop dictating" : "Dictate a note"}
    title={dictation.active ? "Stop dictating (Esc in the field drops it)" : "Dictate a note"}
    disabled={!dictation.active && rika.listening}
    onclick={() => (dictation.active ? dictation.stop() : void dictation.start(text))}
  >
    <Glyph name={dictation.active ? "stop" : "mic"} size={22} stroke={2} />
  </button>
{/if}

<style>
  .mic {
    flex: none;
    position: relative;
    display: grid;
    place-items: center;
    width: var(--mic-size, 52px);
    height: var(--mic-size, 52px);
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--tile-accent, var(--accent));
    color: var(--tile-on-accent, var(--solid-void, var(--surface)));
    cursor: pointer;
    transition: transform var(--motion-ms) var(--motion-ease);
  }
  .mic :global(svg) {
    width: calc(var(--mic-size, 52px) * 0.42);
    height: calc(var(--mic-size, 52px) * 0.42);
  }
  .mic:active {
    transform: scale(0.94);
  }
  .mic:disabled {
    opacity: 0.45;
    cursor: default;
  }
  /* Listening: the stop square on the error hue's tonal step, as iOS's stop. */
  .mic.on {
    background: color-mix(in srgb, var(--error) 22%, var(--tile-well, var(--surface-raised)));
    color: var(--error);
  }
  @media (prefers-reduced-motion: reduce) {
    .mic {
      transition: none;
    }
  }
  :global(:root[data-motion="reduced"]) .mic {
    transition: none;
  }
</style>
