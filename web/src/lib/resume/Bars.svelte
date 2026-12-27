<script lang="ts">
  import type { Bar } from "./score";

  /** What a score is made of. Pressing a part says what is behind it. */
  let { bars }: { bars: Bar[] } = $props();
  const whole = (share: number) => Math.round(share * 100);
</script>

<div>
  {#each bars as { name, share, why } (name)}
    <details>
      <summary class="choice"><span>{name}</span><span class="meter" style:--share={share ?? 0}><i></i></span><b>{share === null ? "–" : whole(share)}</b></summary>
      <p>{share === null ? "No jobs or projects to judge" : why || "Nothing to fix"}</p>
    </details>
  {/each}
</div>

<style>
  div {
    margin-inline: -10px;
  }
  summary {
    display: grid;
    grid-template-columns: 17ch minmax(24px, 1fr) 3ch;
    align-items: center;
    gap: 10px;
    min-height: 28px;
    padding: 0 10px;
    border-radius: var(--r-item);
    font-size: var(--fs-control);
    list-style: none;
    cursor: pointer;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  b {
    color: var(--muted);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    text-align: end;
  }
  p {
    margin: 0;
    padding: 0 10px 8px;
    color: var(--muted);
    font-size: var(--fs-control);
  }
</style>
