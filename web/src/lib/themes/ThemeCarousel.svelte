<script lang="ts">
  import Carousel from "../ui/Carousel.svelte";
  import type { ThemeTokens } from "./contract";

  /**
   * Ctrl + Y: the themes on a sliding strip, the centred one shown live on the whole window. Opening steps to the next
   * theme; Ctrl + Y steps on, Ctrl + Shift + Y back. Picking keeps the centred theme, closing puts the first one back.
   */
  let { themes, current, onpreview, onkeep, oncancel }: {
    themes: readonly ThemeTokens[];
    current: string;
    onpreview: (id: string) => void;
    onkeep: (id: string) => void;
    oncancel: () => void;
  } = $props();
  const start = $derived((Math.max(0, themes.findIndex((theme) => theme.id === current)) + 1) % themes.length);
</script>

<Carousel items={themes} {start} label="Themes" onstep={(theme) => onpreview(theme.id)} onpick={(theme) => onkeep(theme.id)} onclose={oncancel}
  chord={(event) => ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "y" ? (event.shiftKey ? -1 : 1) : 0)}>
  {#snippet card(theme)}
    <span class="window" style:background={theme.roles.void} style:--line={theme.roles.line}>
      <span class="side" style:background={theme.roles.panel}><i style:background={theme.roles.signal}></i>{#each [0, 1, 2, 3] as line (line)}<b style:background={theme.roles.mute}></b>{/each}</span>
      {#each [0, 1, 2, 3] as tile (tile)}
        <span class="tile" style:background={theme.roles.panel}><em style:background={`linear-gradient(90deg, ${theme.graph[tile]}, ${theme.graph[(tile + 1) % theme.graph.length]})`}></em><b style:background={theme.roles.ink}></b></span>
      {/each}
    </span>
  {/snippet}
</Carousel>

<style>
  .window {
    display: grid;
    grid-template-columns: 22% 1fr 1fr;
    grid-template-rows: 1fr 1fr;
    gap: 8px;
    padding: 8px;
  }
  .side,
  .tile {
    border: 1px solid var(--line);
    border-radius: min(6px, var(--r-panel));
    overflow: hidden;
  }
  .side {
    display: grid;
    grid-row: span 2;
    align-content: start;
    gap: 9px;
    padding: 10px 9px;
  }
  .side i {
    width: 13px;
    height: 13px;
    margin-bottom: 5px;
    border-radius: min(3px, var(--r-panel));
  }
  .side b,
  .tile b {
    height: 4px;
    border-radius: min(2px, var(--r-panel));
    opacity: 0.5;
  }
  .side b:nth-of-type(even) {
    width: 65%;
  }
  .tile b {
    display: block;
    width: 38%;
    margin: 9px;
    opacity: 0.8;
  }
  .tile em {
    display: block;
    height: 18px;
    mask: var(--dither-band);
  }
</style>
