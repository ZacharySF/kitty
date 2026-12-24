<script lang="ts">
  import type { MemoryStats } from "./types";

  /**
   * How well it sticks: how likely a card still is to be recalled days after its review, from the FSRS-6 forgetting curve.
   * The line is the middle card, the dots around it reach from the weakest quarter to the strongest; squares are what
   * your own reviews measured, and the dashed line is the recall the deck aims for.
   */
  let { retention }: { retention: MemoryStats["retention"] } = $props();
  const H = 190, LEFT = 42, FOOT = 20, TOP = 6, DAYS = 120, LOW = 0.5;
  let width = $state(0);
  let probe = $state<number | null>(null);

  // R(t, S) = (1 + F·t/S)^(−decay), with F chosen so that R(S, S) = 90%.
  const factor = $derived(Math.pow(0.9, -1 / retention.decay) - 1);
  const recall = (day: number, stability: number) => Math.pow(1 + (factor * day) / stability, -retention.decay);
  const x = (day: number) => LEFT + (Math.min(day, DAYS) / DAYS) * Math.max(0, width - LEFT - 4);
  const y = (share: number) => TOP + ((1 - Math.max(LOW, share)) / (1 - LOW)) * (H - TOP - FOOT);
  const line = (stability: number) => Array.from({ length: DAYS / 2 + 1 }, (_, step) => `${x(step * 2).toFixed(1)} ${y(recall(step * 2, stability)).toFixed(1)}`);
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  const spread = $derived(retention.stability);
  const said = $derived.by(() => {
    if (!spread) return "";
    const day = probe ?? 30;
    return `${percent(recall(day, spread.medium))} after ${day} ${day === 1 ? "day" : "days"}`;
  });
  function move(event: PointerEvent) {
    const box = (event.currentTarget as Element).getBoundingClientRect();
    probe = Math.round(Math.min(DAYS, Math.max(0, ((event.clientX - box.left - LEFT) / (width - LEFT - 4)) * DAYS)));
  }
</script>

<section aria-label="How well it sticks">
  <header><h2>How well it sticks</h2><span>{said}</span></header>
  {#if spread}
    <div class="chart" bind:clientWidth={width} role="img" aria-label={`A middle card is recalled ${percent(recall(30, spread.medium))} of the time after 30 days; the aim is ${percent(retention.target)}`}
      onpointermove={move} onpointerleave={() => (probe = null)}>
      <!-- The spread is masked into dots, so it is a layer of its own under the crisp lines. -->
      <svg class="spread" {width} height={H} aria-hidden="true"><path d={`M${line(spread.strong).join("L")}L${line(spread.weak).reverse().join("L")}Z`} /></svg>
      <svg {width} height={H} aria-hidden="true">
        {#each [1, 0.75, 0.5] as share (share)}
          <line class="grid" x1={LEFT} x2={width} y1={y(share)} y2={y(share)} />
          <text x={LEFT - 6} y={y(share) + 4} text-anchor="end">{percent(share)}</text>
        {/each}
        {#each [0, 30, 60, 90, 120] as day (day)}<text x={x(day)} y={H - 2} text-anchor={day === 0 ? "start" : day === DAYS ? "end" : "middle"}>{day === DAYS ? "120 days" : day}</text>{/each}
        <line class="target" x1={LEFT} x2={width} y1={y(retention.target)} y2={y(retention.target)} />
        <path class="middle" d={`M${line(spread.medium).join("L")}`} />
        {#each retention.measured as bucket (bucket.t)}
          <rect class="measured" x={x(bucket.t) - 3} y={y(bucket.r) - 3} width="6" height="6"><title>{percent(bucket.r)} of {bucket.n} reviews after about {bucket.t} days</title></rect>
        {/each}
        {#if probe !== null}<line class="probe" x1={x(probe)} x2={x(probe)} y1={TOP} y2={H - FOOT} />{/if}
      </svg>
    </div>
  {:else}<p class="muted">Shows after your first reviews.</p>{/if}
</section>

<style>
  .chart {
    position: relative;
    height: 190px;
    overflow: hidden;
  }
  svg {
    position: absolute;
    inset: 0;
  }
  .spread {
    fill: var(--accent);
    mask: var(--dither-grain);
  }
  .grid {
    stroke: var(--hairline);
  }
  text {
    fill: var(--subtle);
    font: var(--fs-chrome) var(--font-ui);
  }
  .target {
    stroke: var(--muted);
    stroke-dasharray: 3 4;
  }
  .middle {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
  }
  .measured {
    fill: var(--ink);
  }
  .probe {
    stroke: var(--muted);
  }
  p {
    margin: 0;
  }
</style>
