<script lang="ts">
  import { apiObjectUrl } from "../../api";

  /** A picture, filling its place. One just put here is shown from what was given, any other from where Notes keeps it. */
  let { image, given }: { image: string | null; given: string | undefined } = $props();
  let stored = $state("");
  let lost = $state("");
  $effect(() => {
    if (given || !image) return;
    let url = "", gone = false;
    apiObjectUrl(`/notes/attachments/${image}`).then((next) => { if (gone) URL.revokeObjectURL(next); else stored = url = next; },
      (cause: Error & { status?: number }) => { lost = cause.status === 404 ? "This picture was deleted." : cause.message; });
    return () => { gone = true; URL.revokeObjectURL(url); };
  });
</script>

{#if lost}<p class="pane muted">{lost}</p>
{:else if given || stored}<img src={given || stored} alt="" draggable="false" />{/if}

<style>
  img {
    display: block;
    width: 100%;
    height: var(--piece-height, auto);
    max-height: var(--picture-most, none);
    border-radius: var(--r-panel);
    object-fit: cover;
  }
  p {
    height: 100%;
    margin: 0;
    padding: 14px 16px;
  }
</style>
