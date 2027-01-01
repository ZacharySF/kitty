<script lang="ts">
  import type { Laid } from "./bits";
  import type { Faces } from "./face";
  import type { Page } from "./types";
  import Words from "./Words.svelte";

  /** Printing: the black turns to white paper from the top down, and that is the PDF. A press or a key puts the sheet back. */
  let { page, laid, tops, faces, spot, onclose }: { page: Page; laid: Laid; tops: number[]; faces: Faces; spot: { x: number; y: number; k: number }; onclose: () => void } = $props();
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (any key closes it: Resumes.svelte) -->
<div class="print" role="img" aria-label="The page as it is printed" onclick={onclose}>
  <div class="paper">
    <div class="sheet" style={`width:${page.size[0]}px;height:${page.size[1] + (tops.at(-1) ?? 0)}px;transform:translate(${spot.x}px,${spot.y}px) scale(${spot.k})`}><Words {page} {laid} {tops} {faces} /></div>
  </div>
</div>

<style>
  .print {
    position: absolute;
    inset: 0;
    z-index: 5;
  }
  .paper {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: #000;
    animation: paper 0.6s cubic-bezier(0.4, 0, 0.4, 1) both;
  }
  @keyframes paper {
    from {
      clip-path: inset(0 0 100% 0);
    }
    to {
      clip-path: inset(0 0 0% 0);
    }
  }
  .sheet {
    position: absolute;
    background: #fff;
    color: #000;
    font-variant-ligatures: none;
    text-rendering: geometricPrecision;
    transform-origin: 0 0;
  }
</style>
