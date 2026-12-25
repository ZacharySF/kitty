<script lang="ts">
  import type { Snippet } from "svelte";
  /** What just changed, with its Undo, over the foot of a page (whose root is `position: relative`). */
  let { children, busy = false, onundo }: { children: Snippet; busy?: boolean; onundo: () => void } = $props();
</script>

<div class="undo" role="status">
  <span>{@render children()}</span>
  <button type="button" class="text-button" disabled={busy} onclick={onundo}>Undo</button>
</div>

<style>
  .undo {
    position: absolute;
    bottom: 20px;
    left: 50%;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 14px;
    max-width: calc(100% - 28px);
    padding: 4px 14px;
    transform: translateX(-50%);
    border: 1px solid var(--hairline);
    border-radius: var(--r-menu);
    background: var(--solid-raised);
    color: var(--muted);
    font-size: var(--fs-control);
    animation: undo-in var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  span :global(strong) {
    color: var(--ink);
    font-weight: 500;
  }
  @keyframes undo-in {
    from { opacity: 0; }
  }
</style>
