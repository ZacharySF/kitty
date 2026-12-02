<script lang="ts">
  import type { View } from "../../../workspace";

  /** A pipeline look with nothing to draw: what failed, or with no applications yet, the way to find some. */
  let { error, onview }: { error: string; onview?: (view: View) => unknown } = $props();
</script>

{#if error}<p class="note" role="alert">{error}</p>
{:else}
  <p class="empty"><span class="note">No applications yet.</span><button type="button" class="pill" onclick={() => onview?.("jobs")}>Find jobs</button></p>
{/if}

<style>
  p {
    margin: 0;
  }
  .note {
    color: var(--tile-muted);
    font-size: var(--fs-control);
  }
  .empty {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: auto;
  }
  /* Above the title's press, which covers the tile. */
  button {
    position: relative;
    z-index: 1;
  }
</style>
