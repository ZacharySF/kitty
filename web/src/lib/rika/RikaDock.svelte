<script lang="ts">
  import { buildStore } from "../build.svelte";
  import Icon from "../Icon.svelte";
  import RikaPanel from "./RikaPanel.svelte";

  /**
   * Rika over any page (Ctrl + R, owned by App.svelte): home's own Rika panel. It opens
   * floating in the bottom-right corner, over the page, which keeps its width. "Dock to the
   * side" (`docked`, by `ondock`) stands it on the right below the top bar at the width Rika's
   * column has on home, and the page narrows beside it (it publishes --rika-dock-space, which
   * styles.css takes off main). One component in both places, so a draft survives the switch.
   * While it shows, it stands in for the drawer and the reply toasts, as home's panel does.
   * Escape inside it, Close or Ctrl + R again closes it (`onclose`).
   */
  let { docked, ondock, onclose }: { docked: boolean; ondock: (docked: boolean) => void; onclose: () => void } = $props();
  // Home's column: `ui.home.rika` of home's content box (main less home's 26px sides, at most 1560px), or its default.
  const share = $derived(buildStore.build.ui.home.rika);
  const width = $derived(!docked
    ? "clamp(340px, 28vw, 420px)"
    : share
      ? `calc((min(100vw - 32px - var(--build-editor-space, 0px), 1560px) - 52px) * ${share})`
      : "clamp(340px, 30vw, 460px)");
  $effect(() => {
    if (!docked) return;
    // Home's 48px gap between the page and Rika; main's own 26px side padding is part of it.
    document.documentElement.style.setProperty("--rika-dock-space", `calc(${width} + 48px)`);
    return () => document.documentElement.style.removeProperty("--rika-dock-space");
  });
  function keydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    onclose();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside class="rika-dock" class:floating={!docked} aria-label={docked ? "Rika side panel" : "Rika floating panel"} style:width onkeydown={keydown}>
  <RikaPanel id="rika-dock" active>
    {#snippet tail()}<span class="controls">
        {#if docked}<button type="button" class="icon-button" aria-label="Float" title="Float in the corner" onclick={() => ondock(false)}>
            <Icon name="float" size={16} />
          </button>
        {:else}<button type="button" class="icon-button" aria-label="Dock to the side" title="Dock to the side" onclick={() => ondock(true)}>
            <Icon name="dock-side" size={16} />
          </button>{/if}
        <button type="button" class="icon-button" aria-label="Close Rika" title="Close · Ctrl R or Escape" onclick={onclose}>
          <Icon name="close" size={16} />
        </button>
      </span>{/snippet}
  </RikaPanel>
</aside>

<style>
  /* Docked: where home's Rika column stands. Home's 12px top and the workbench's 10px gap below
     the bar, the workbench's 16px and home's 26px sides, the workbench's 10px foot. */
  .rika-dock {
    position: fixed;
    top: calc(var(--workbench-top, 0px) + 22px);
    right: calc(var(--build-editor-space, 0px) + 42px);
    bottom: 10px;
    z-index: 30;
    display: flex;
    flex-direction: column;
  }
  /* Floating: a card in the bottom-right corner, over the page. */
  .rika-dock.floating {
    top: auto;
    right: calc(var(--build-editor-space, 0px) + 20px);
    bottom: 20px;
    height: min(560px, calc(100dvh - var(--workbench-top, 0px) - 40px));
    box-sizing: border-box;
    padding: 6px 14px 10px;
    border: 1px solid var(--border);
    border-radius: var(--r-panel, 16px);
    background: var(--solid-panel, var(--surface-raised));
    box-shadow: var(--overlay-shadow, 0 18px 44px color-mix(in srgb, #000 30%, transparent));
  }
  .rika-dock :global(.rika-panel) {
    width: 100%;
  }
  .controls {
    display: flex;
    align-self: center;
    gap: 2px;
  }
  /* Phone widths: no room beside the page, so Rika covers it on the theme's raised surface. */
  @media (max-width: 599.98px) {
    .rika-dock {
      left: 10px;
      right: 10px;
      width: auto !important;
      padding: 0 12px;
      background: var(--surface-raised);
      border-radius: var(--r-panel);
    }
  }
</style>
