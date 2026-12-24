<script lang="ts">
  import { api } from "../../api";
  import DueForecast from "./DueForecast.svelte";
  import RetentionCurve from "./RetentionCurve.svelte";
  import ReviewCalendar from "./ReviewCalendar.svelte";
  import type { MemoryStats } from "./types";

  /** Three questions about a deck (0 is every deck): what is coming, how well it sticks, when it was reviewed. */
  let { deckId, revision }: { deckId: number; revision: number } = $props();

  let stats = $state<MemoryStats | null>(null);
  let error = $state("");
  let request = 0;
  $effect(() => {
    void revision;
    const query = new URLSearchParams({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" });
    if (deckId) query.set("deck_id", String(deckId));
    const current = ++request;
    error = "";
    api<MemoryStats>(`/flashcards/stats?${query}`).then(
      (result) => { if (current === request) stats = result; },
      (cause) => { if (current === request) error = (cause as Error).message; },
    );
  });
</script>

{#if error}<p class="error-banner" role="alert">{error}</p>{/if}
{#if stats}
  <div class="stats">
    <DueForecast forecast={stats.forecast} />
    <RetentionCurve retention={stats.retention} />
    <ReviewCalendar days={stats.heatmap} streak={stats.streak} />
  </div>
{/if}

<style>
  .stats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--gap);
  }
  .stats > :global(section) {
    display: grid;
    grid-template-rows: auto 1fr;
    gap: 18px;
    min-width: 0;
    padding: 16px 18px 18px;
    border: 1px solid var(--hairline);
    border-radius: min(10px, var(--r-panel));
  }
  .stats > :global(section:last-child) {
    grid-column: 1 / -1;
  }
  .stats :global(section > header) {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .stats :global(section > header h2) {
    margin: 0;
  }
  .stats :global(section > header span) {
    overflow: hidden;
    color: var(--muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  @media (max-width: 900px) {
    .stats {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
