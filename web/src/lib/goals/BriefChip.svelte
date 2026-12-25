<script lang="ts">
  import Popover from "../ui/Popover.svelte";
  import BriefItems from "./BriefItems.svelte";
  import { morningBrief } from "./brief.svelte";

  /**
   * "Morning brief" under home's question, marked while it is new. It opens a list of what Rika found for your goals
   * today; opening it marks the brief seen. Hidden while today has no brief.
   */
  $effect(() => morningBrief.start());
  const brief = $derived(morningBrief.brief);
  let open = $state(false);
</script>

{#if brief && (brief.items.length || brief.notes.length)}
  <Popover bind:open label="Morning brief" placement="bottom-start" class="rika-brief-popover" onopen={() => void morningBrief.seen()}>
    {#snippet trigger(props)}
      <button type="button" class="button brief-chip" aria-label={brief.seen ? undefined : "Morning brief, new"} {...props}>{#if !brief.seen}<i class="mark" aria-hidden="true"></i>{/if}Morning brief</button>
    {/snippet}
    <BriefItems items={brief.items} onopen={() => (open = false)} />
    {#each brief.notes as note, index (index)}<p>{note}</p>{/each}
  </Popover>
{/if}

<style>
  .mark {
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
    background: var(--accent);
  }
  /* Outranks the popover's own width and height (ui/Popover.svelte). */
  :global(html:root body .kitty-popover.rika-brief-popover) {
    width: min(400px, calc(100vw - 16px));
    max-height: min(560px, calc(100dvh - 24px));
    padding: 6px;
  }
  p {
    margin: 0;
    padding: 8px 10px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
</style>
