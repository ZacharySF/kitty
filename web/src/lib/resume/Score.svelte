<script lang="ts">
  import type { Score } from "./score";

  /** One number with its range and what real resumes score. */
  let { score, name }: { score: Score; /** What the number says. */ name: string } = $props();
  const whole = (share: number) => Math.round(share * 100);
</script>

<section aria-label={name} title="A judgement, not a measurement: nothing links it to interviews">
  <b class="figure">{whole(score.value)}</b>
  <p><strong>{name}</strong> Likely {whole(score.low)} to {whole(score.high)}</p>
  {#if score.beside}<p class="beside">{score.beside}</p>{/if}
</section>

<style>
  section {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-content: start;
    align-items: center;
    gap: 4px 12px;
  }
  .figure {
    color: var(--ink);
    font-size: 48px;
    line-height: 1.1;
  }
  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-control);
    line-height: 1.35;
  }
  .beside {
    grid-column: 1 / -1;
  }
  strong {
    display: block;
    color: var(--ink);
    font-size: calc(var(--fs-control) + 2px);
    font-weight: 600;
  }
</style>
