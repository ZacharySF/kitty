<script lang="ts">
  import type { Snippet } from "svelte";
  import BrandMark from "../../lib/BrandMark.svelte";
  import Icon from "../../lib/Icon.svelte";

  /** The app window, static: App.svelte's system bar (its global classes) over the page. */
  let { children, tail }: { children: Snippet; tail?: Snippet } = $props();
</script>

<div class="window">
  <header class="system-bar">
    <div class="bar-start">
      <span class="wordmark"><span class="brand-mark"><BrandMark size={26} /></span><span class="word">rika<span class="brand-dot">!</span></span></span>
    </div>
    <nav class="workspace-groups">
      {#each ["Brain", "Plan", "Rika", "Career", "Study"] as group (group)}<span class="group">{group}</span>{/each}
    </nav>
    <div class="bar-end">
      {#if tail}{@render tail()}{/if}
      <span class="tabs">1 tab</span>
      <span class="system-command"><Icon name="jobs" size={18} /></span>
      <span class="system-command"><Icon name="settings" size={18} /></span>
    </div>
  </header>
  <div class="page">{@render children()}</div>
</div>

<style>
  .window {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
    padding: 10px 16px 0;
  }
  .system-bar {
    flex: none;
  }
  .group {
    display: inline-flex;
    align-items: center;
    height: 32px;
    padding: 0 12px;
    color: var(--ink);
    font-size: 15px;
  }
  .tabs {
    color: var(--muted);
    font-size: 13px;
    margin-right: 10px;
  }
  .system-command {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    color: var(--ink);
  }
  .page {
    position: relative;
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
</style>
