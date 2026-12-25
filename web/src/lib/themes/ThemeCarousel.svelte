<script lang="ts">
  import { untrack } from "svelte";
  import type { ThemeTokens } from "./contract";

  /**
   * Ctrl + Y: the themes on a sliding strip, the centred one shown live on the whole window.
   * Opening steps to the next theme; Ctrl + Y or → steps on, Ctrl + Shift + Y or ← back.
   * Enter or a click keeps the centred theme, Escape puts the first one back.
   */
  let { themes, current, onpreview, onkeep, oncancel }: {
    themes: readonly ThemeTokens[];
    current: string;
    onpreview: (id: string) => void;
    onkeep: (id: string) => void;
    oncancel: () => void;
  } = $props();

  /** Opening steps once past the theme in use. */
  function opening() {
    const start = Math.max(0, themes.findIndex((theme) => theme.id === current));
    return themes.length > 1 ? (start + 1) % themes.length : start;
  }
  let index = $state(opening());
  const centred = $derived(themes[index]);
  // Only the centred theme drives the preview; what the preview itself reads and writes is not followed.
  $effect(() => {
    const id = centred?.id;
    if (id) untrack(() => onpreview(id));
  });

  let dialog = $state<HTMLDialogElement>();
  $effect(() => {
    const node = dialog;
    if (!node) return;
    node.showModal();
    node.focus();
    return () => node.close();
  });

  function step(by: number) {
    if (themes.length) index = (index + by + themes.length) % themes.length;
  }
  /** How far a theme sits from the centre: the short way round when there are enough that the ends stay out of sight. */
  function offset(at: number) {
    const count = themes.length;
    const distance = at - index;
    if (count < 7) return distance;
    return distance > count / 2 ? distance - count : distance < -count / 2 ? distance + count : distance;
  }
  function key(event: KeyboardEvent) {
    const chord = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "y";
    if (chord || event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      step(event.key === "ArrowLeft" || (chord && event.shiftKey) ? -1 : 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (centred) onkeep(centred.id);
    }
  }
</script>

<dialog bind:this={dialog} class="theme-carousel" aria-label="Themes" tabindex="-1" oncancel={(event) => { event.preventDefault(); oncancel(); }}
  onclick={(event) => { if (event.target === dialog) oncancel(); }} onkeydown={key}>
  <div class="strip">
    {#each themes as theme, at (theme.id)}
      {@const away = offset(at)}
      <button type="button" class="card" data-theme-card aria-current={at === index ? "true" : undefined} aria-label={theme.label} tabindex={at === index ? 0 : -1} class:far={Math.abs(away) > 2}
        style:--away={away} style:--distance={Math.abs(away)} onclick={() => { index = at; onkeep(theme.id); }}>
        <span class="window" style:background={theme.roles.void} style:--line={theme.roles.line}>
          <span class="side" style:background={theme.roles.panel}><i style:background={theme.roles.signal}></i>{#each [0, 1, 2, 3] as line (line)}<b style:background={theme.roles.mute}></b>{/each}</span>
          {#each [0, 1, 2, 3] as tile (tile)}
            <span class="tile" style:background={theme.roles.panel}><em style:background={`linear-gradient(90deg, ${theme.graph[tile]}, ${theme.graph[(tile + 1) % theme.graph.length]})`}></em><b style:background={theme.roles.ink}></b></span>
          {/each}
        </span>
      </button>
    {/each}
    <p aria-live="polite">{centred?.label ?? ""}</p>
  </div>
</dialog>

<style>
  :global(:root body) dialog.theme-carousel {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100dvh;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    outline: none;
    overflow: hidden;
  }
  .theme-carousel[open] {
    display: grid;
    align-content: center;
  }
  /* The live theme behind is the point: nothing veils it but the strip. */
  :global(:root body) dialog.theme-carousel::backdrop {
    background: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .strip {
    --w: min(400px, 68vw);
    --h: calc(var(--w) * 0.62);
    position: relative;
    height: calc(var(--h) + 116px);
    border-block: 1px solid var(--hairline);
    background: var(--solid-panel);
    transition: background-color var(--motion-ms, 160ms) ease;
  }
  /* Each card sits by its distance from the centre: that one large, the rest smaller and dimmer. */
  .card {
    position: absolute;
    top: calc(36px + var(--h) / 2);
    left: 50%;
    z-index: calc(10 - var(--distance));
    width: var(--w);
    height: var(--h);
    padding: 0;
    background: none;
    opacity: calc(1 - var(--distance) * 0.3);
    transform: translate(calc(-50% + var(--away) * var(--w) * (1 - var(--distance) * 0.06)), -50%) scale(calc(1 - var(--distance) * 0.22));
    transition: transform calc(var(--motion-ms, 160ms) * 2.4) cubic-bezier(0.22, 1, 0.36, 1), opacity calc(var(--motion-ms, 160ms) * 2.4) ease;
    will-change: transform;
  }
  .card.far {
    opacity: 0;
    pointer-events: none;
  }
  .card:focus-visible {
    outline: none;
  }
  .window {
    display: grid;
    grid-template-columns: 22% 1fr 1fr;
    grid-template-rows: 1fr 1fr;
    gap: 8px;
    width: 100%;
    height: 100%;
    padding: 8px;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: min(12px, var(--r-panel));
  }
  .card[aria-current="true"] .window {
    outline: 2px solid var(--ink);
    outline-offset: 4px;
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
  p {
    position: absolute;
    inset: auto 0 22px;
    max-width: none;
    margin: 0;
    color: var(--ink);
    font: 600 var(--fs-title) / 1.3 var(--font-ui);
    text-align: center;
  }
</style>
