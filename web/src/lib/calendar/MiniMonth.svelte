<script lang="ts">
  import Icon from "../Icon.svelte";
  import { dateAt } from "./dates";
  import { stepDate, viewDays } from "./views";

  /** A month to jump about in: a click on a day goes there. */
  let { selected, today, onpick }: { selected: string; today: string; onpick: (day: string) => void } = $props();
  let month = $state("");
  $effect.pre(() => {
    month = selected.slice(0, 7);
  });
  const days = $derived(viewDays("month", `${month}-01`));
  const title = $derived(new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" }).format(dateAt(`${month}-01`)));
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: "narrow", timeZone: "UTC" });
  const shift = (step: number) => (month = stepDate("month", `${month}-01`, step).slice(0, 7));
</script>

<div class="mini" role="group" aria-label={`Go to a day in ${title}`}>
  <header>
    <h3>{title}</h3>
    <button type="button" class="icon-button back" aria-label="Previous month" onclick={() => shift(-1)}><Icon name="chevron-right" size={15} /></button>
    <button type="button" class="icon-button" aria-label="Next month" onclick={() => shift(1)}><Icon name="chevron-right" size={15} /></button>
  </header>
  <div class="days">
    {#each days.slice(0, 7) as day (day)}<span aria-hidden="true">{weekday.format(dateAt(day))}</span>{/each}
    {#each days as day (day)}
      <button type="button" class:out={day.slice(0, 7) !== month} class:today={day === today} aria-pressed={day === selected}
        aria-current={day === today ? "date" : undefined} aria-label={`Go to ${day}`} onclick={() => onpick(day)}>{Number(day.slice(8))}</button>
    {/each}
  </div>
</div>

<style>
  header {
    display: flex;
    align-items: center;
    margin-bottom: 4px;
  }
  h3 {
    margin: 0 auto 0 0;
  }
  .back :global(svg) {
    transform: scaleX(-1);
  }
  .days {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  span {
    align-content: center;
    height: 26px;
    color: var(--subtle);
  }
  .days button {
    height: 32px;
    padding: 0;
    border-radius: var(--r-control);
    background: none;
    color: var(--ink);
  }
  .days .out {
    color: var(--subtle);
  }
  .days button:hover {
    background: var(--wash);
  }
  .days button[aria-pressed="true"] {
    background: color-mix(in srgb, var(--ink) 13%, transparent);
  }
  .days .today {
    color: var(--today-ink);
    font-weight: 700;
  }
</style>
