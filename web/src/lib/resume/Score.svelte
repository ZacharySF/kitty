<script lang="ts">
  import type { Score } from "./score";

  /** One number with its range and what real resumes score, and what it is made of. Pressing a part says what is behind it. */
  let { score, name }: { score: Score; /** What the number says. */ name: string } = $props();
  const whole = (share: number) => Math.round(share * 100);
</script>

<section aria-label={name}>
  <header>
    <b class="figure">{whole(score.value)}</b>
    <p title="A judgement, not a measurement: nothing links it to interviews"><strong>{name}</strong> Likely {whole(score.low)} to {whole(score.high)}{#if score.beside}<br />{score.beside}{/if}</p>
  </header>
  <div class="bars">
    {#each score.bars as { name, share, why } (name)}
      {#if share !== null}
        <details>
          <summary class="choice"><span>{name}</span><span class="meter" style:--share={share}><i></i></span><b>{whole(share)}</b></summary>
          <p>{why || "Nothing to fix"}</p>
        </details>
      {/if}
    {/each}
  </div>
</section>

<style>
  section {
    display: grid;
    gap: 12px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 18px;
  }
  .figure {
    color: var(--ink);
    font-size: 58px;
  }
  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  strong {
    display: block;
    color: var(--ink);
    font-size: calc(var(--fs-control) + 2px);
    font-weight: 600;
  }
  .bars {
    margin-inline: -10px;
  }
  summary {
    display: grid;
    grid-template-columns: 17ch minmax(0, 1fr) 3ch;
    align-items: center;
    gap: 12px;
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
  summary > b {
    color: var(--muted);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    text-align: end;
  }
  details > p {
    padding: 0 10px 8px;
  }
</style>
